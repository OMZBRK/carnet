// Extraction du texte des documents Office (docx, pptx, xlsx) et OpenDocument (odt, odp),
// sans dépendance : ce sont des archives ZIP contenant du XML.
import { inflateRawSync } from 'node:zlib';

function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Archive illisible');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count && off + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    entries.set(buf.toString('utf8', off + 46, off + 46 + nameLen), { method, csize, local });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: [...entries.keys()],
    text(name) {
      const e = entries.get(name);
      if (!e) return '';
      const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
      const data = buf.subarray(start, start + e.csize);
      if (e.method === 0) return data.toString('utf8');
      if (e.method === 8) return inflateRawSync(data).toString('utf8');
      return '';
    },
  };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, c) =>
    c[0] === '#' ? String.fromCodePoint(c[1].toLowerCase() === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10)) : (ENT[c] ?? m),
  );

function xmlToText(xml, paraClose) {
  return decode(
    xml
      .replace(/<(w:tab|a:tab|text:tab)\b[^>]*\/>/g, '\t')
      .replace(/<(w:br|a:br|text:line-break)\b[^>]*\/>/g, '\n')
      .replace(paraClose, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const bySlideNumber = (a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] || 0) - Number(b.match(/(\d+)\.xml$/)?.[1] || 0);

export const OFFICE_EXT = new Set(['docx', 'pptx', 'xlsx', 'odt', 'odp']);

export function officeToText(buf, ext) {
  const z = readZip(buf);
  if (ext === 'docx') return xmlToText(z.text('word/document.xml'), /<\/w:p>/g);
  if (ext === 'pptx') {
    const slides = z.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(bySlideNumber);
    return slides
      .map((name, i) => {
        const body = xmlToText(z.text(name), /<\/a:p>/g);
        const notesName = name.replace('slides/slide', 'notesSlides/notesSlide');
        const notes = z.names.includes(notesName) ? xmlToText(z.text(notesName), /<\/a:p>/g).replace(/^\d+$/m, '').trim() : '';
        return `## Diapositive ${i + 1}\n${body}${notes ? `\n\nNotes : ${notes}` : ''}`;
      })
      .join('\n\n');
  }
  if (ext === 'xlsx') return xmlToText(z.text('xl/sharedStrings.xml'), /<\/si>/g);
  if (ext === 'odt' || ext === 'odp') return xmlToText(z.text('content.xml'), /<\/text:(p|h)>/g);
  return '';
}
