import test from "node:test";
import assert from "node:assert/strict";
import { detectCover, rectify, validCorners } from "../book-scan-geometry.js";

const polygon = [{x:.18,y:.12},{x:.78,y:.18},{x:.84,y:.87},{x:.13,y:.82}];
function sample(book) {
  const width=150,height=170,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const inside=book && polygon.every((a,i)=>{
      const b=polygon[(i+1)%4];
      return (b.x-a.x)*(y/(height-1)-a.y)-(b.y-a.y)*(x/(width-1)-a.x)>=0;
    });
    data.set(inside?[170,30,45,255]:[25,50,35,255],4*(y*width+x));
  }
  return {width,height,data};
}
test("detecta las cuatro esquinas de una tapa en perspectiva",()=>{
  const corners=detectCover(sample(true));
  assert.ok(corners);
  corners.forEach((p,i)=>assert.ok(Math.hypot(p.x-polygon[i].x,p.y-polygon[i].y)<.04));
});
test("fondo uniforme requiere ajuste manual y un cruce de esquinas es inválido",()=>{
  assert.equal(detectCover(sample(false)),null);
  assert.equal(validCorners([polygon[0],polygon[2],polygon[1],polygon[3]]),false);
});
test("rectifica en color y conserva las cuatro esquinas",()=>{
  const source=sample(true);
  const output=new Uint8ClampedArray(60*90*4);
  rectify(source,polygon,60,90,output);
  assert.deepEqual([...output.slice(4*(45*60+30),4*(45*60+30)+4)],[170,30,45,255]);
  const square={width:2,height:2,data:Uint8ClampedArray.from([126,0,0,255,0,126,0,255,0,0,126,255,255,255,255,255])};
  const small=new Uint8ClampedArray(16);
  rectify(square,[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],2,2,small);
  assert.deepEqual(small,square.data);
});
