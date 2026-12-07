(() => {
  let ocrLibrary;
  async function getWorker() {
    if (!window.Tesseract) {
      if (!ocrLibrary) ocrLibrary = new Promise((resolve,reject) => {
        const tag = document.createElement('script');
        tag.src = '/vendor/list-reader/ocr.min.js';
        tag.onload = resolve;
        tag.onerror = () => { ocrLibrary = null; tag.remove(); reject(Error('No pudimos cargar el lector de imágenes. Revisá tu conexión.')); };
        document.head.append(tag);
      });
      await ocrLibrary;
    }
    return window.Tesseract.createWorker('spa',1,{
      workerBlobURL:false,
      workerPath:location.origin+'/vendor/list-reader/worker.min.js',
      corePath:location.origin+'/vendor/list-reader/tesseract-core-lstm.wasm.js',
      langPath:location.origin+'/vendor/list-reader'
    });
  }
// PDF text is often emitted column by column, rather than in reading order.
function schoolBookPage(items) {
  const cells = items.filter(item => item.str?.trim() && item.transform).map(item => ({
    text: item.str.trim(), x: item.transform[4], y: -item.transform[5],
    center: item.transform[4] + item.width / 2, height: Math.abs(item.height)
  })).sort((a,b) => a.y-b.y || a.x-b.x);
  const lines = [];
  for (const cell of cells) {
    let line = lines.at(-1);
    if (!line || cell.y-line.y > Math.max(1,cell.height*.3)) {
      line = {y:cell.y, cells:[]};
      lines.push(line);
    }
    line.cells.push(cell);
  }
  for (const line of lines) line.cells.sort((a,b) => a.x-b.x);
  const text = lines.map(line => line.cells.map(cell=>cell.text).join(' ')).join('\n');
  const header = lines.find(line => line.cells.some(c => /^t[ií]tulo$/i.test(c.text)) &&
    line.cells.some(c => /^isbn\b/i.test(c.text)));
  if (!header) return {text};
  const title = header.cells.find(c=>/^t[ií]tulo$/i.test(c.text));
  const isbn = header.cells.find(c=>/^isbn\b/i.test(c.text));
  const author = header.cells.find(c=>/^autor/i.test(c.text));
  const notes = header.cells.find(c=>/^observa/i.test(c.text));
  if (!author || isbn.x >= title.x || author.x <= title.x) return {text};
  const gap = author.center-title.center;
  const left = title.center - (title.center-isbn.center)*.65;
  const right = title.center + gap*.60;
  const preceding = notes && header.cells.filter(c=>c.x<notes.x).at(-1);
  const notesLeft = preceding ? notes.center-(notes.center-preceding.center)*.7 : Infinity;
  const books = [];
  let pending = [], count = 0;
  const reject = /\b(booklet|cuadernillo|fotocopias?|material (?:digital|elaborado)|classroom|preparad[oa] por|elaborad[oa] por)\b/i;
  for (const line of lines.slice(lines.indexOf(header)+1)) {
    pending.push(...line.cells);
    const anchor = line.cells.find(c=>c.x < left && Math.abs(c.center-isbn.center) < (title.center-isbn.center)*.48 &&
      /^(?:[-–—]|(?:97[89])?[\dXx][\dXx -]{8,16})$/.test(c.text));
    if (!anchor) continue;
    count++;
    const name = pending.filter(c=>c.x>=left && c.x<right).map(c=>c.text).join(' ').replace(/^[“"]|[”"]$/g,'').trim();
    const note = pending.filter(c=>c.x>=notesLeft).map(c=>c.text).join(' ');
    if (name.length >= 3 && name.length <= 120 && /\p{L}/u.test(name) &&
        !reject.test(name) && !(/^[–—-]$/.test(anchor.text) && reject.test(note))) books.push({title:name, isbn:/^[–—-]$/.test(anchor.text) ? "" : anchor.text.replace(/[\s-]/g,"").toUpperCase()});
    pending = [];
  }
  // Unfamiliar or incomplete tables go through the text classifier.
  if (!count || pending.some(c => c.x>=left && c.x<right && /\p{L}/u.test(c.text))) return {text};
  return {books};
}

  async function classify(text,progress) {
    if (!text.trim()) return [];
    progress('Identificando libros con IA…');
    const token = (await window.colegioLibreSupabase.auth.getSession()).data.session?.access_token;
    if (!token) throw Error('Iniciá sesión para analizar la lista.');
    const books = [];
    let chunk = '';
    async function flush() {
      if (!chunk.trim()) return;
      const response = await fetch('/api/school-list-books',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({text:chunk, includeIsbn:true})
      });
      const result = await response.json().catch(()=>({}));
      if (!response.ok || !Array.isArray(result.books)) throw Error(result.error || 'No pudimos leer la lista con IA.');
      books.push(...result.books);
      chunk = '';
    }
    for (const line of text.split('\n')) {
      if (line.length > 14000) throw Error('Elegí una página con menos texto.');
      if (chunk && chunk.length + line.length + 1 > 14000) await flush();
      chunk += (chunk ? '\n' : '') + line;
    }
    await flush();
    return books;
  }
  async function read(file, progress, booksOnly = false) {
    let worker, pdf;
    async function recognize(image) {
      worker ||= await getWorker();
      return (await worker.recognize(image)).data.text;
    }
    try {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
        const text = await recognize(file);
        return booksOnly ? classify(text,progress) : text;
      }
      const base = '/vendor/list-reader/';
      const lib = await import(base+'pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc = base+'pdf.worker.min.mjs';
      pdf = await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
      if (pdf.numPages > 12) throw Error('Elegí un PDF de hasta 12 páginas.');
      const lines = [];
      for (let n=1; n<=pdf.numPages; n++) {
        progress('Leyendo página '+n+' de '+pdf.numPages+'…');
        const page = await pdf.getPage(n);
        const items = (await page.getTextContent()).items;
        const text = items.map(item => (item.str || '')+(item.hasEOL?'\n':' ')).join('');
        if (text.trim().length >= 8) {
          if (booksOnly) {
            const parsed = schoolBookPage(items);
            lines.push(...(parsed.books ?? await classify(parsed.text,progress)));
          } else lines.push(text);
        }
        else {
          const size = page.getViewport({scale:1});
          const viewport = page.getViewport({scale:Math.min(2.2,2200/Math.max(size.width,size.height))});
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          const scanned = await recognize(canvas);
          if (booksOnly) lines.push(...await classify(scanned,progress));
          else lines.push(scanned);
          canvas.width = canvas.height = 0;
        }
        page.cleanup();
      }
      return booksOnly ? lines : lines.join('\n');
    } finally { await worker?.terminate(); await pdf?.destroy(); }
  }
  window.readSchoolList = read;
})();
