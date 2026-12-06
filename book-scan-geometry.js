// Corners are normalized, clockwise from the top left.
export function validCorners(points) {
  return points.every((a, i) => {
    const b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    return a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1 &&
      (b.x-a.x)*(c.y-b.y) - (b.y-a.y)*(c.x-b.x) > 0.008;
  });
}

// Find sustained color boundaries rather than individual letters or highlights.
// Each candidate represents a straight edge with a small camera tilt.
export function detectCover({ data, width, height }) {
  function findEdge(vertical, far) {
    const across = vertical ? width : height, along = vertical ? height : width;
    let best = { score: 0 };
    for (let mid = 3; mid < across - 3; mid++) {
      if ((far ? across - mid : mid) > across * 0.48) continue;
      for (let tilt = -0.6; tilt <= 0.601; tilt += 0.03) {
        let strength = 0, hits = 0;
        for (let t = Math.floor(along * 0.22); t < along * 0.78; t += 2) {
          const pos = Math.round(mid + tilt * (t - along/2));
          if (pos < 2 || pos >= across-2) continue;
          const i = 4 * (vertical ? t * width + pos : pos * width + t);
          const step = 8 * (vertical ? 1 : width);
          const delta = Math.max(...[0,1,2].map(c => Math.abs(data[i-step+c] - data[i+step+c])));
          if (delta >= 27) hits++;
          strength += Math.min(delta, 90);
        }
        const samples = Math.ceil(along * 0.56 / 2);
        const score = strength / samples * (hits / samples);
        if (score > best.score) best = { score, tilt, offset: mid - tilt * along / 2 };
      }
    }
    return best;
  }
  const [left,right,top,bottom] = [[true,false],[true,true],[false,false],[false,true]].map(a => findEdge(...a));
  if (Math.min(left.score,right.score,top.score,bottom.score) < 17) return null;
  function intersect(v,h) {
    const x = (v.offset + v.tilt * h.offset) / (1 - v.tilt * h.tilt);
    return { x: x/(width-1), y: (h.offset + h.tilt*x)/(height-1) };
  }
  const corners = [intersect(left,top),intersect(right,top),intersect(right,bottom),intersect(left,bottom)];
  return validCorners(corners) ? corners : null;
}

// Inverse projective mapping from the rectangular output to the photographed plane.
export function rectify(source, points, width, height, output) {
  const [a,b,c,d] = points.map(p => ({ x:p.x*(source.width-1), y:p.y*(source.height-1) }));
  const dx1=b.x-c.x, dx2=d.x-c.x, dx3=a.x-b.x+c.x-d.x;
  const dy1=b.y-c.y, dy2=d.y-c.y, dy3=a.y-b.y+c.y-d.y;
  const det=dx1*dy2-dx2*dy1;
  const g=(dx3*dy2-dx2*dy3)/det, h=(dx1*dy3-dx3*dy1)/det;
  const ax=b.x-a.x+g*b.x, bx=d.x-a.x+h*d.x;
  const ay=b.y-a.y+g*b.y, by=d.y-a.y+h*d.y;
  for (let row=0; row<height; row++) {
    const v=row/(height-1);
    for (let col=0; col<width; col++) {
      const u=col/(width-1), z=1+g*u+h*v;
      const x=Math.max(0,Math.min(source.width-1,(ax*u+bx*v+a.x)/z));
      const y=Math.max(0,Math.min(source.height-1,(ay*u+by*v+a.y)/z));
      const ix=Math.floor(x), iy=Math.floor(y), fx=x-ix, fy=y-iy;
      const tl=4*(iy*source.width+ix), tr=tl+(ix+1<source.width?4:0);
      const down=iy+1<source.height?4*source.width:0;
      const dst=4*(row*width+col);
      for(let ch=0;ch<3;ch++) {
        const p=tl+ch,q=tr+ch,s=source.data;
        output[dst+ch]=(1-fy)*((1-fx)*s[p]+fx*s[q])+fy*((1-fx)*s[p+down]+fx*s[q+down]);
      }
      output[dst+3]=255;
    }
  }
}
