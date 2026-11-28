'use strict';
const $=id=>document.getElementById(id);
const programId='5tYZusuSXshSAVEttWXVwWb4BGepsuyGS3BZ2fcmopvF';
const endpoint='https://api.devnet.solana.com';
const explorer=(kind,id)=>'https://explorer.solana.com/'+kind+'/'+encodeURIComponent(id)+'?cluster=devnet';
const short=s=>s.slice(0,7)+'…'+s.slice(-5);
const units=(base,decimals=2)=>{
  const digits=String(base).padStart(decimals+1,'0');
  return decimals ? digits.slice(0,-decimals)+'.'+digits.slice(-decimals):digits;
};
let proof, example='race', revision=0, customLookup=false;
function facts(rows){
  $('facts').replaceChildren(...rows.map(([key,value])=>{
    const row=document.createElement('div'),label=document.createElement('dt'),v=document.createElement('dd');
    label.textContent=key;v.textContent=value;row.append(label,v);return row;
  }));
}
function drawReceipt({mode,title,detail,rows=[],address=null,error=false}){
  $('mode').textContent=mode;$('mode').classList.toggle('error',error);
  $('receiptTitle').textContent=title;$('detail').textContent=detail;facts(rows);
  $('explore').hidden=!address;if(address)$('explore').href=explorer('address',address);
}
function evidenceRow(label,value,signature){
  const row=document.createElement('tr'), name=document.createElement('td');
  const amount=document.createElement('td'), action=document.createElement('td'), link=document.createElement('a');
  name.textContent=label;amount.textContent=value;
  link.textContent=short(signature)+' ↗';link.setAttribute('aria-label','Inspect '+label+' transaction on Explorer');
  link.href=explorer('tx',signature);link.target='_blank';link.rel='noopener';
  action.append(link);row.append(name,amount,action);return row;
}
function showExample(which,preserveLookup=false){
  example=which;
  if(!preserveLookup)customLookup=false;
  const race=which==='race';
  $('race').setAttribute('aria-pressed',String(race));$('dropped').setAttribute('aria-pressed',String(!race));
  if(!proof)return;
  const r=proof.receipt,recovery=proof.lostReply;
  if(!preserveLookup){
    revision++;
    $('verify').disabled=false;
    $('buyer').value=r.buyer;$('order').value=race?r.order:recovery.order;
    const address=race?proof.receiptAddress:recovery.address;
    drawReceipt({mode:'Published devnet record',title:units(r.amountBaseUnits)+' test tokens',
      detail:race?'One order was submitted twice. Only one attempt moved the purchase price.':'The seller dropped the HTTP reply. A fresh buyer process recovered this receipt while the seller was offline.',
      rows:[['Order',short($('order').value)],['Merchant account',short(r.merchantTokenAccount)],['Receipt',short(address)]],address});
  }
  settlementTrace.draw(proof,race);
  $('report').hidden=race;
  $('reportTitle').textContent=recovery.report.title;
  $('reportTrips').textContent=recovery.report.passengerTrips.toLocaleString()+' passenger trips';
  $('caseDesc').textContent=race?'Two independently signed attempts for the same saved order. Credits below come from the finalized transactions.':'The buyer persisted the order before sending it. After recovery, the seller returned the fictional city transit report.';
  $('rows').replaceChildren(...(race?proof.attempts.map((a,i)=>evidenceRow('Worker '+(i?'B':'A'),'+'+units(a.merchantCreditBaseUnits),a.signature)):
    [evidenceRow('Report order','+'+units(r.amountBaseUnits),recovery.payment)]));
  $('cost').textContent=race?'Network fees: '+proof.attempts.map(a=>a.feeLamports.toLocaleString()+' lamports').join(' + ')+'. Receipt deposit: '+proof.storageLamports.toLocaleString()+' lamports.':'The seller returned no confirmation. Recovery used only the buyer address and saved order ID.';
}
async function verify(event){
  event.preventDefault();const current=++revision;
  const buyer=$('buyer').value.trim(),order=$('order').value.trim().toLowerCase();let address;
  try{
    const {PublicKey}=solanaWeb3;
    const raw=Uint8Array.from(order.match(/../g)??[],b=>parseInt(b,16));
    if(!/^[0-9a-f]{64}$/.test(order))throw Error('Use a 64-character hexadecimal order ID.');
    address=PublicKey.findProgramAddressSync([new TextEncoder().encode('onedebit-v1'),new PublicKey(buyer).toBytes(),raw],new PublicKey(programId))[0].toBase58();
  }catch{drawReceipt({mode:'Check the lookup details',title:'Invalid address or order',detail:'Use a Solana buyer address and a 64-character hexadecimal order ID.',error:true});return}
  $('verify').disabled=true;
  drawReceipt({mode:'Live devnet lookup',title:'Checking settlement…',detail:'Reading the finalized account directly from the network.'});
  try {
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getAccountInfo',params:[address,{commitment:'finalized',encoding:'base64'}]})});
    if(!response.ok)throw Error('Devnet returned HTTP '+response.status+'.');
    const result=await response.json();if(result.error || !result.result)throw Error('The network could not complete this lookup.');
    if(current!==revision)return;
    const a=result.result.value;
    if(!a){drawReceipt({mode:'Live devnet result',title:'No finalized receipt yet',detail:'This lookup found no settled order at the latest finalized slot. An earlier payment may still be in flight.',address});return;}
    const bytes=Uint8Array.from(atob(a.data[0]),x=>x.charCodeAt(0));
    const pub=(from)=>new solanaWeb3.PublicKey(bytes.slice(from,from+32)).toBase58();
    const hex=(from)=>Array.from(bytes.slice(from,from+32),x=>x.toString(16).padStart(2,'0')).join('');
    if(a.owner!==programId||bytes.length!==176||new TextDecoder().decode(bytes.slice(0,8))!=='ONEDEB01'||pub(8)!==buyer||hex(40)!==order)throw Error('Account failed the OneDebit receipt checks.');
    const mint=pub(104),amount=new DataView(bytes.buffer).getBigUint64(136,true).toString();
    const known=mint===proof?.receipt.mint;
    drawReceipt({mode:'Verified directly on devnet',title:known?units(amount)+' test tokens':amount+' base units',
      detail:'Payment finalized. This receipt confirms settlement for the saved order.',
      rows:[['Merchant account',short(pub(72))],['Token mint',short(mint)],['Finalized slot',result.result.context.slot.toLocaleString()],['Receipt',short(address)]],address});
  }catch(error){if(current===revision)drawReceipt({mode:'Live status unknown',title:'Couldn’t verify settlement',detail:error.message+' Try again or inspect the account in Explorer.',address,error:true});}
  finally{
    if(current===revision){
      $('verify').disabled=false;
      const panel=$('output');
      const box=panel.getBoundingClientRect();
      if(box.bottom<0 || box.top>window.innerHeight)panel.scrollIntoView({block:'center'});
    }
  }
}
$('lookup').addEventListener('submit',verify);
for(const name of ['race','dropped'])$(name).addEventListener('click',()=>showExample(name));
for(const id of ['buyer','order'])$(id).addEventListener('input',()=>{customLookup=true;revision++;$('verify').disabled=false;drawReceipt({mode:'Custom lookup',title:'Ready to verify',detail:'Check this buyer and order against finalized devnet state.'});});
fetch('proof.json').then(r=>{if(!r.ok)throw Error();return r.json()}).then(p=>{proof=p;showExample(example,customLookup)}).catch(()=>{
  $('traceSummary').textContent='Recorded example unavailable.';
  if(!customLookup)drawReceipt({mode:'Example unavailable',title:'Enter a buyer and order',detail:'You can still verify any OneDebit receipt directly.'});
});
