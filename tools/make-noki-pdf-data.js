// sample-noki.pdf 만들기 1단계: samples/sample-noki.psd 에서 배경 그림(PNG)과 글자 정보(JSON)를 뽑아요
//   node tools/make-noki-pdf-data.js <폴더>   →  <폴더>/noki-bg.png, <폴더>/noki-text.json
//   2단계: python tools/make-noki-pdf.py <폴더> samples/sample-noki.pdf  (PyMuPDF·맑은 고딕 필요)
const fs=require("fs"),path=require("path"),agPsd=require("ag-psd"),{createCanvas}=require("@napi-rs/canvas");
agPsd.initializeCanvas(()=>{throw 1},(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}));
const psd=agPsd.readPsd(fs.readFileSync("samples/sample-noki.psd"),{useImageData:true});
const bg=psd.children[0].imageData; const c=createCanvas(bg.width,bg.height); const g=c.getContext("2d"); const d=g.createImageData(bg.width,bg.height); d.data.set(bg.data); g.putImageData(d,0,0);
fs.writeFileSync(process.argv[2]+"/noki-bg.png", c.toBuffer("image/png"));
const out=psd.children.slice(1).map(l=>({name:l.name,left:l.left,top:l.top,bottom:l.bottom,text:l.text.text,size:l.text.style.fontSize,color:l.text.style.fillColor,font:l.text.style.font.name,base:l.text.transform[5],x:l.text.transform[4],runs:(l.text.styleRuns||[]).map(r=>({length:r.length,color:r.style.fillColor}))}));
fs.writeFileSync(process.argv[2]+"/noki-text.json", JSON.stringify(out,null,1));
console.log(out.length, psd.width, psd.height);
