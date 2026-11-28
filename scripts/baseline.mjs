// Baseline charges are deliberately restricted to the disposable local ledger.
import assert from 'node:assert/strict';
import {Keypair, PublicKey, Transaction, TransactionInstruction} from '@solana/web3.js';
import {createTransferCheckedInstruction,getOrCreateAssociatedTokenAccount,getAccount} from '@solana/spl-token';
export async function localBaseline({connection,buyer,source,mint,amount}) {
  const destination=await getOrCreateAssociatedTokenAccount(connection,buyer,mint,Keypair.generate().publicKey);
  const memoProgram=new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
  const order=Keypair.generate().publicKey;
  const lifetime=await connection.getLatestBlockhash();
  const send=async worker=>{
    const tx=new Transaction({feePayer:buyer.publicKey,...lifetime});
    tx.add(new TransactionInstruction({programId:memoProgram,keys:[],data:Buffer.from(order.toBase58()+'/'+worker)}),
      createTransferCheckedInstruction(source,mint,destination.address,buyer.publicKey,amount,2));
    tx.sign(buyer);
    const signature=await connection.sendRawTransaction(tx.serialize());
    const result=await connection.confirmTransaction({...lifetime,signature},'confirmed');
    assert.equal(result.value.err,null);
    return signature;
  };
  const attempts=await Promise.all(['A','B'].map(send));
  const credited=(await getAccount(connection,destination.address)).amount;
  assert.equal(credited,amount*2n);
  return {method:'Two ordinary token transfers bearing the same order ID in their memos',attempts,creditedBaseUnits:credited.toString()};
}
