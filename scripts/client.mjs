import {createHash} from 'node:crypto';
import {PublicKey, SystemProgram, TransactionInstruction} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID} from '@solana/spl-token';

export const PROGRAM = new PublicKey('5tYZusuSXshSAVEttWXVwWb4BGepsuyGS3BZ2fcmopvF');
export const hash = value => createHash('sha256').update(value).digest();
export function receiptAddress(buyer, order) {
  return PublicKey.findProgramAddressSync([Buffer.from('onedebit-v1'), buyer.toBuffer(), order], PROGRAM)[0];
}
export function settle({buyer, source, destination, mint, order, amount, digest}) {
  const data = Buffer.alloc(73);
  data[0] = 1;
  order.copy(data, 1);
  data.writeBigUInt64LE(amount, 33);
  digest.copy(data, 41);
  return new TransactionInstruction({programId:PROGRAM, data, keys:[
    {pubkey: buyer, isSigner:true, isWritable:true},
    {pubkey: source, isSigner:false, isWritable:true},
    {pubkey: destination, isSigner:false, isWritable:true},
    {pubkey: mint, isSigner:false, isWritable:false},
    {pubkey: receiptAddress(buyer,order), isSigner:false, isWritable:true},
    {pubkey:SystemProgram.programId, isSigner:false, isWritable:false},
    {pubkey:TOKEN_PROGRAM_ID, isSigner:false, isWritable:false},
  ]});
}
export function decodeReceipt(account) {
  if (!account?.owner.equals(PROGRAM) || account.data.length !== 176 || account.data.subarray(0,8).toString() !== 'ONEDEB01') {
    throw new Error('No valid OneDebit settlement receipt');
  }
  const d=account.data;
  return {buyer:new PublicKey(d.subarray(8,40)).toBase58(),order:d.subarray(40,72).toString('hex'),
    merchantTokenAccount:new PublicKey(d.subarray(72,104)).toBase58(),mint:new PublicKey(d.subarray(104,136)).toBase58(),
    amountBaseUnits:d.readBigUInt64LE(136).toString(),requestHash:d.subarray(144,176).toString('hex')};
}
