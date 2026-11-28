// Run against a local validator with the deployed program, or explicitly select devnet.
import assert from 'node:assert/strict';
import {localBaseline} from './baseline.mjs';
import {exerciseRecovery} from './merchant-flow.mjs';
import {readFileSync, writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {Connection, Keypair, PublicKey, Transaction, TransactionInstruction} from '@solana/web3.js';
import {createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount} from '@solana/spl-token';
import {PROGRAM, hash, receiptAddress, settle, decodeReceipt} from './client.mjs';

const [rpc, keyFile, output] = process.argv.slice(2);
if(!rpc || !keyFile || !output) throw new Error('Usage: npm run proof -- <rpc> <test-payer-file> <evidence.json>');
const connection = new Connection(rpc,'confirmed');
const genesis = await connection.getGenesisHash();
const devnet = genesis === 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
if(!devnet && !['localhost','127.0.0.1','[::1]'].includes(new URL(rpc).hostname)) throw new Error('Use disposable local validator or devnet only');
if(genesis.startsWith('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp')) throw new Error('Mainnet prohibited');
const buyer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyFile,'utf8'))));
const receiver = Keypair.generate().publicKey;
assert((await connection.getAccountInfo(PROGRAM))?.executable,'Program must be deployed');
const mint = await createMint(connection,buyer,buyer.publicKey,null,2);
const src = await getOrCreateAssociatedTokenAccount(connection,buyer,mint,buyer.publicKey);
const dst = await getOrCreateAssociatedTokenAccount(connection,buyer,mint,receiver);
await mintTo(connection,buyer,mint,src.address,buyer,10000n);
const order = randomBytes(32);
const digest = hash('fixture: city transit ridership report / 2026-Q3 / v1');
const quote = {buyer:buyer.publicKey,source:src.address,destination:dst.address,mint,order,amount:750n,digest};
const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const balance = async()=> (await getAccount(connection,dst.address,'confirmed')).amount;
async function prepare(q,label) {
  const lifetime=await connection.getLatestBlockhash('confirmed');
  const tx=new Transaction({feePayer:buyer.publicKey,...lifetime}).add(
    new TransactionInstruction({programId:memoProgram,keys:[],data:Buffer.from(label)}),settle(q));
  tx.sign(buyer);
  return {lifetime, bytes:tx.serialize()};
}
async function submit(p) {
  const signature=await connection.sendRawTransaction(p.bytes,{skipPreflight:true,maxRetries:4});
  const result=await connection.confirmTransaction({...p.lifetime,signature},'confirmed');
  return {signature,error:result.value.err};
}
console.log('Order ID:', quote.order.toString('hex'));
console.log('Purchase price: 7.50 test tokens');
const before=await balance();
const prepared=await Promise.all(['worker-A','worker-B'].map(label=>prepare(quote,label)));
console.log('Submitting two independently signed transactions for this order...');
const attempts=await Promise.all(prepared.map(submit));
assert(attempts.every(a=>a.error===null),JSON.stringify(attempts));
assert.notEqual(attempts[0].signature,attempts[1].signature);
const after=await balance();
assert.equal(after-before,750n);
const address=receiptAddress(buyer.publicKey,order);
const reader=new Connection(rpc,'confirmed');
const info=await reader.getAccountInfo(address);
const receipt=decodeReceipt(info);
assert.equal(receipt.requestHash,digest.toString('hex'));
assert.equal(receipt.amountBaseUnits,'750');
assert.equal(receipt.merchantTokenAccount,dst.address.toBase58());
const conflict=await submit(await prepare({...quote,amount:751n},'changed quote'));
assert.deepEqual(conflict.error,{InstructionError:[1,{Custom:41}]});
assert.equal(await balance(),after);
const fresh=await submit(await prepare({...quote,order:randomBytes(32)},'another purchase'));
assert.equal(fresh.error,null);
assert.equal(await balance(),after+750n);
const insufficientOrder=randomBytes(32);
const insufficient=await submit(await prepare({...quote,order:insufficientOrder,amount:100000n},'insufficient balance'));
assert(insufficient.error);
assert.equal(await reader.getAccountInfo(receiptAddress(buyer.publicKey,insufficientOrder)),null);
assert.equal(await balance(),after+750n);
await Promise.all(attempts.map((a,i)=>reader.confirmTransaction({...prepared[i].lifetime,signature:a.signature},'finalized')));
for(const attempt of attempts) {
  const tx=await reader.getTransaction(attempt.signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
  assert(tx?.meta && !tx.meta.err,'Finalized transaction metadata is required');
  attempt.feeLamports=tx.meta.fee;
  const index=tx.transaction.message.getAccountKeys().staticAccountKeys.findIndex(k=>k.equals(dst.address));
  const readBalance=balances=>BigInt(balances.find(b=>b.accountIndex===index)?.uiTokenAmount.amount ?? '0');
  attempt.merchantCreditBaseUnits=(readBalance(tx.meta.postTokenBalances)-readBalance(tx.meta.preTokenBalances)).toString();
}
assert.deepEqual(attempts.map(a=>a.merchantCreditBaseUnits).sort(),['0','750']);
for (const [i, attempt] of attempts.entries()) {
  const tokens=(Number(attempt.merchantCreditBaseUnits)/100).toFixed(2);
  console.log('Worker '+(i===0?'A':'B')+': merchant +'+tokens+', network fee '+attempt.feeLamports+' lamports');
}
console.log('Total merchant credit: 7.50 test tokens');
console.log('Finalized receipt:', address.toBase58());
const finalized=decodeReceipt(await reader.getAccountInfo(address,'finalized'));
assert.deepEqual(finalized,receipt);
const lostReply=await exerciseRecovery({connection,rpc,quote,prepare,submit});
const baseline=devnet?undefined:await localBaseline({connection,buyer,source:src.address,mint,amount:quote.amount});
const result={baseline,lostReply,cluster:devnet?'devnet':'local validator',genesis,program:PROGRAM.toBase58(),at:new Date().toISOString(),
  receiptAddress:address.toBase58(),receipt,merchantBefore:before.toString(),merchantAfterRace:after.toString(),
  decimals:2,storageLamports:info.lamports,attempts,conflict,fresh,insufficient};
writeFileSync(output,JSON.stringify(result,null,2)+'\n');
console.log('PASS: distinct concurrent signatures, one credit, independent receipt, conflicting terms, fresh order, insufficient balance rollback.');
console.log(result.cluster, result.receiptAddress);
