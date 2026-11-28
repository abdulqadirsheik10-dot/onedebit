// Real loopback HTTP, real settlement callback. This fictional public report is free to inspect.
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {receiptAddress,decodeReceipt} from './client.mjs';

const run=promisify(execFile);
const report={title:'City transit ridership / 2026-Q3',source:'Fictional test dataset',passengerTrips:18420};
export async function exerciseRecovery({connection, rpc, quote, prepare, submit}) {
  const order=randomBytes(32);
  const savedOrder=order.toString('hex');
  const address=receiptAddress(quote.buyer,order);
  const journal=await mkdtemp(join(tmpdir(),'onedebit-worker-'));
  const savedPath=join(journal,'pending.json');
  await writeFile(savedPath,JSON.stringify({buyer:quote.buyer.toBase58(),order:savedOrder}),{flag:'wx'});
  const signed=await prepare({...quote,order},'lost HTTP reply');
  let merchantAttempt;
  let serverFault;
  const server=createServer(async (req,res)=>{
    try {
      if(req.method==='POST' && req.url==='/orders/'+savedOrder) {
        let wire='';
        for await(const chunk of req) {
          wire+=chunk.toString();
          if(wire.length>2000) throw new Error('Oversized demo transaction');
        }
        const bytes=Buffer.from(wire,'base64');
        assert(bytes.equals(signed.bytes),'Only the quoted signed demo purchase is accepted');
        merchantAttempt=await submit({bytes,lifetime:signed.lifetime});
        assert.equal(merchantAttempt.error,null);
        // Simulate a connection loss only after the real settlement completes.
        res.destroy();return;
      }
      if(req.method==='GET' && req.url==='/reports/'+savedOrder) {
        const receipt=decodeReceipt(await connection.getAccountInfo(address,'finalized'));
        assert.equal(receipt.requestHash,quote.digest.toString('hex'));
        assert.equal(receipt.merchantTokenAccount,quote.destination.toBase58());
        assert.equal(receipt.amountBaseUnits,quote.amount.toString());
        assert.equal(receipt.mint,quote.mint.toBase58());
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(report));return;
      }
      res.writeHead(404);res.end();
    } catch(err){serverFault=err;res.writeHead(500);res.end();}
  });
  const listen=()=>new Promise((resolve,reject)=>{
    server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve('http://127.0.0.1:'+server.address().port)});
  });
  const close=()=>new Promise(resolve=>server.close(resolve));
  let url=await listen();
  try{
    // The HTTP worker exits on the lost reply. Recovery starts in another process.
    const buyerWorker = `try { await fetch(process.argv[1],{method:'POST',body:process.argv[2]});process.exit(1) } catch { process.exit(0) }`;
    await run(process.execPath,['--input-type=module','-e',buyerWorker,url+'/orders/'+savedOrder,signed.bytes.toString('base64')]);
    if(serverFault)throw serverFault;
    assert(merchantAttempt?.signature);
    await close();
    console.log('HTTP connection dropped after payment. Seller stopped.');
    await connection.confirmTransaction({...signed.lifetime,signature:merchantAttempt.signature},'finalized');
    // Fresh process receives only RPC, buyer public address and previously saved order ID.
    const cmd=fileURLToPath(new URL('./recover.mjs',import.meta.url));
    const {stdout}=await run(process.execPath,[cmd,rpc,'--saved',savedPath]);
    const independent=JSON.parse(stdout);
    assert.equal(independent.state,'paid');
    assert.equal(independent.address,address.toBase58());
    console.log('Fresh buyer process recovered settlement:', independent.state);
    url=await listen();
    const response=await fetch(url+'/reports/'+savedOrder);
    assert.equal(response.status,200);assert.deepEqual(await response.json(),report);
    console.log('Seller restarted. Report retrieved:', report.passengerTrips, 'fictional passenger trips');
    return {order:savedOrder,address:address.toBase58(),payment:merchantAttempt.signature,
      lostHttpResponse:true,recoveredInFreshProcessWithSellerOffline:true,report};
  } finally {if(server.listening)await close();await rm(journal,{recursive:true,force:true});}
}
