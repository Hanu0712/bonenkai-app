const FORM_URL='https://docs.google.com/forms/d/e/1FAIpQLSdNK_ACoidURS6HjLL7za4r0-l9C1nV4g2PW8TXp8x6EVYMsA/formResponse';
export const ENTRIES=Object.freeze({name:'entry.1043733930',kana:'entry.21455518',phone:'entry.612378345',ng:'entry.1567902660',drink:'entry.179209251'});
const CONFIRMATION='VIPランチ会のご回答を受け付けました。';

export function validateLunch(body){
  if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('ご入力内容をご確認ください。');
  const limits={name:100,kana:100,phone:30,ng:500,drink:20},record={};
  for(const [key,max]of Object.entries(limits)){
    if(typeof body[key]!=='string'||!body[key].trim()||[...body[key].trim()].length>max)throw new Error('入力に不足があります。5項目をご確認ください。');
    record[key]=body[key].trim();
  }
  if(!/^[ぁ-ゖゝゞー\s　]+$/.test(record.kana))throw new Error('読み仮名はひらがなでご入力ください。');
  const phone=record.phone.normalize('NFKC').replace(/[\s()（）-]/g,'');
  if(!/^\+?\d{8,15}$/.test(phone))throw new Error('電話番号を正しくご入力ください。');
  if(!['アルコール','ソフトドリンク'].includes(record.drink))throw new Error('乾杯のお飲み物を選択してください。');
  return record;
}

export async function forwardLunch(record,fetchService=fetch){
  const params=new URLSearchParams();
  for(const [key,entry]of Object.entries(ENTRIES))params.set(entry,record[key]);
  const response=await fetchService(FORM_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:params.toString(),signal:AbortSignal.timeout(25000)});
  if(!response.ok)return false;
  const html=await response.text();
  return html.includes(CONFIRMATION);
}

export function createLunchHandler({ready=()=>process.env.MUSUBU_VIP_FORM_READY==='true',forward=forwardLunch}={}){
  return async function handler(req,res){
    res.setHeader?.('Cache-Control','no-store');
    if(req.method!=='POST')return res.status(405).json({ok:false,error:'この操作では回答を送信できません。'});
    if(!ready())return res.status(503).json({ok:false,error:'ただいま受付の準備中です。ご案内までお待ちください。'});
    let record;
    try{record=validateLunch(req.body);}catch(error){return res.status(400).json({ok:false,error:error.message});}
    try{
      if(!await forward(record))return res.status(502).json({ok:false,error:'回答の保存を確認できませんでした。主催者へお問い合わせください。'});
      return res.status(200).json({ok:true});
    }catch{
      return res.status(502).json({ok:false,error:'通信のため回答の保存を確認できませんでした。主催者へお問い合わせください。'});
    }
  };
}
export default createLunchHandler();
