// Signed-out recovery: the caller needs no secret, merchant API or transaction signature.
import {readFileSync} from 'node:fs';
import {Connection, PublicKey} from '@solana/web3.js';
import {receiptAddress, decodeReceipt} from './client.mjs';
const [rpc, buyerOrFlag, idOrPath] = process.argv.slice(2);
const {buyer:wallet, order:orderHex}=buyerOrFlag==='--saved'
  ? JSON.parse(readFileSync(idOrPath,'utf8'))
  : {buyer:buyerOrFlag,order:idOrPath};
if (!rpc || !wallet || !/^[a-f0-9]{64}$/.test(orderHex??'')) throw new Error('Usage: node scripts/recover.mjs <rpc> <buyer-public-key> <64-hex-order-id>');
const buyer = new PublicKey(wallet);
const order = Buffer.from(orderHex,'hex');
const address = receiptAddress(buyer,order);
try {
  const account = await new Connection(rpc,'finalized').getAccountInfo(address);
  if (!account) {
    console.log(JSON.stringify({state:'not_observed',address:address.toBase58()}));
    process.exitCode=2;
  } else {
    const receipt=decodeReceipt(account);
    if(receipt.buyer!==wallet || receipt.order!==orderHex) throw new Error('Receipt identity mismatch');
    console.log(JSON.stringify({state:'paid',address:address.toBase58(),receipt}));
  }
} catch(error) {
  console.error('Unknown payment status:',error.message);
  process.exitCode=1;
}
