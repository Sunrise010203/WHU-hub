import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { MAX_DOCUMENT_DEMO_BYTES, type OfficeKind, type OfficePreview } from './document-demo-store';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace';
const editorUnsupported = () => Error('这份文件没有可在网页编辑的普通文本。可下载原件继续修改。');
const encoder = new XMLSerializer();
const elements = (root: Document | Element, ns: string, name: string) => Array.from(root.getElementsByTagNameNS(ns, name));
const children = (root: Element, ns: string, name: string) => Array.from(root.children).filter(child => child.namespaceURI === ns && child.localName === name);

type TextBlock = { text: string; role: 'title' | 'heading' | 'body' | 'caption'; nodes: Element[]; size?: number };
type Part = { path: string; xml: Document; blocks: TextBlock[] };
export type OfficeEditField = { id: string; role: TextBlock['role']; text: string; editable: boolean };
export type OfficeEditPage = { label: string; fields: OfficeEditField[] };
export type OfficeEditResult = { original: Blob; officePreview: OfficePreview };
export type OfficeEditSession = { pages: OfficeEditPage[]; save: (values: Record<string, string>) => OfficeEditResult };

function parseXml(bytes: Uint8Array | undefined) {
  if (!bytes || bytes.length > 3 * 1024 * 1024) throw editorUnsupported();
  const source = strFromU8(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw editorUnsupported();
  const document = new DOMParser().parseFromString(source, 'application/xml');
  if (document.getElementsByTagName('parsererror').length) throw editorUnsupported();
  return document;
}

function textBlock(paragraph: Element, ns: string, role: TextBlock['role']): TextBlock | undefined {
  const descendants = elements(paragraph, ns, 't');
  // Some containers (e.g. a drawing in Word) contain separate paragraphs.
  const nodes = descendants.filter(node => {
    let parent = node.parentElement;
    while (parent && !(parent.namespaceURI === ns && parent.localName === 'p')) parent = parent.parentElement;
    return parent === paragraph;
  });
  const text = nodes.map(node => node.textContent || '').join('');
  if (!nodes.length) return;
  const runs = children(paragraph, ns, 'r');
  const simple = Array.from(paragraph.children).every(child =>
    child.namespaceURI === ns && ['pPr', 'r', 'endParaRPr', 'bookmarkStart', 'bookmarkEnd', 'proofErr'].includes(child.localName))
    && runs.every(run => Array.from(run.children).every(child => child.namespaceURI === ns && ['rPr', 't'].includes(child.localName)))
    && nodes.every(node => runs.includes(node.parentElement!));
  const styles = nodes.map(node => children(node.parentElement!, ns, 'rPr')[0]).map(style => style ? encoder.serializeToString(style) : '');
  const size = elements(paragraph, ns, 'rPr').reduce((max, style) => Math.max(max, Number(style.getAttribute('sz')) || 0), 0);
  return { text, role, size, nodes: simple && styles.every(style => style === styles[0]) ? nodes : [] };
}

function wordPart(files: Record<string, Uint8Array>): Part {
  const path = 'word/document.xml', xml = parseXml(files[path]);
  const body = elements(xml, word, 'body')[0];
  if (!body) throw editorUnsupported();
  const blocks = children(body, word, 'p').flatMap(paragraph => {
    const properties = children(paragraph, word, 'pPr')[0];
    const style = properties && children(properties, word, 'pStyle')[0]?.getAttributeNS(word, 'val');
    const block = textBlock(paragraph, word, style === 'Title' ? 'title' : style?.startsWith('Heading') ? 'heading' : 'body');
    return block ? [block] : [];
  });
  return { path, xml, blocks };
}

function slideParts(files: Record<string, Uint8Array>): Part[] {
  const main = parseXml(files['ppt/presentation.xml']);
  const relations = parseXml(files['ppt/_rels/presentation.xml.rels']);
  const targets = new Map(Array.from(relations.documentElement.children)
    .filter(item => item.localName === 'Relationship' && item.getAttribute('Type') === relationship + '/slide' && item.getAttribute('TargetMode') !== 'External')
    .map(item => [item.getAttribute('Id'), item.getAttribute('Target')]));
  const slideList = elements(main, presentation, 'sldId');
  if (!slideList.length || slideList.length > 50) throw editorUnsupported();
  const used = new Set<string>();
  return slideList.map(slide => {
    const target = targets.get(slide.getAttributeNS(relationship, 'id'));
    if (!target) throw editorUnsupported();
    const url = new URL(target, 'https://local-ooxml.invalid/ppt/presentation.xml');
    const path = url.pathname.slice(1);
    if (url.origin !== 'https://local-ooxml.invalid' || url.search || url.hash ||
        !/^ppt\/slides\/[A-Za-z0-9_.-]+\.xml$/.test(path) || used.has(path)) throw editorUnsupported();
    used.add(path);
    const xml = parseXml(files[path]);
    const blocks = elements(xml, presentation, 'txBody').flatMap(body =>
      children(body, drawing, 'p').flatMap(paragraph => {
        const block = textBlock(paragraph, drawing, 'body');
        return block ? [block] : [];
      }));
    for (const block of blocks) if (/^课堂汇报\s*\/|^\d+\s*\/\s*\d+$/.test(block.text.trim())) block.role = 'caption';
    const title = blocks.filter(block => block.role !== 'caption').sort((a, b) => (b.size || 0) - (a.size || 0))[0];
    if (title) title.role = 'title';
    return { path, xml, blocks };
  });
}

async function unpackOfficeDocument(original: Blob) {
  if (!original.size || original.size > MAX_DOCUMENT_DEMO_BYTES) throw editorUnsupported();
  let total = 0, entries = 0;
  const files = unzipSync(new Uint8Array(await original.arrayBuffer()), { filter(entry) {
    total += entry.originalSize;
    if (++entries > 850 || total > 48 * 1024 * 1024 || entry.originalSize > 24 * 1024 * 1024 ||
        entry.name.includes('\\') || entry.name.startsWith('/') || entry.name.split('/').includes('..') ||
        ['__proto__', 'constructor', 'prototype'].includes(entry.name)) throw editorUnsupported();
    return true;
  } });
  if (!files['[Content_Types].xml']) throw editorUnsupported();
  return files;
}

function officeParts(files: Record<string, Uint8Array>, kind: OfficeKind) {
  const parts = kind === 'word' ? [wordPart(files)] : slideParts(files);
  if (parts.reduce((total, part) => total + part.blocks.length, 0) > 350) throw editorUnsupported();
  return parts;
}

export async function officeText(original: Blob, kind: OfficeKind): Promise<string[][]> {
  let parts: Part[];
  try { parts = officeParts(await unpackOfficeDocument(original), kind); }
  catch { throw Error('无法读取这份文件的正文，请下载原件核对。'); }
  // Preserve page position even when a slide has no text.
  const pages = parts.map(part => part.blocks.map(block => block.text).filter(text => text.trim()));
  if (pages.flat().reduce((size, text) => size + text.length, 0) > 100_000) {
    throw Error('文字内容超出在线对比范围。请选择较短的文档，或下载两个版本核对。');
  }
  return pages;
}

export async function openOfficeDocument(original: Blob, kind: OfficeKind): Promise<OfficeEditSession> {
  const files = await unpackOfficeDocument(original);
  const readParts = () => officeParts(files, kind);
  const parts = readParts();
  if (!parts.some(part => part.blocks.some(block => block.nodes.length && block.role !== 'caption'))) throw editorUnsupported();
  const pages = parts.map((part, page) => ({
    label: kind === 'word' ? '正文' : `第 ${page + 1} 页`,
    fields: part.blocks.map((block, index) => ({ id: `${page}:${index}`, role: block.role, text: block.text, editable: !!block.nodes.length && block.role !== 'caption' })),
  }));

  return { pages, save(values) {
    const updated = { ...files };
    const officePreview: OfficePreview = { kind, pages: pages.map(page => ({ label: page.label, blocks: [] })) };
    let changed = false;
    for (const [pageIndex, part] of readParts().entries()) {
      let partChanged = false;
      for (const [blockIndex, block] of part.blocks.entries()) {
        const proposed = values[`${pageIndex}:${blockIndex}`];
        const text = block.nodes.length && block.role !== 'caption' && proposed !== undefined ? proposed : block.text;
        if (text !== block.text) {
          if (/[\u0000-\u001f\uFFFE\uFFFF]/u.test(text) || text.length > 4000) throw Error('编辑内容包含不受支持的字符，或单段超过 4000 字。');
          block.nodes[0].textContent = text;
          if (kind === 'word' && text.trim() !== text) block.nodes[0].setAttributeNS(xmlNamespace, 'xml:space', 'preserve');
          for (const node of block.nodes.slice(1)) node.textContent = '';
          partChanged = changed = true;
        }
        officePreview.pages[pageIndex].blocks.push({ role: block.role, text });
      }
      if (partChanged) updated[part.path] = strToU8(encoder.serializeToString(part.xml));
    }
    if (!changed) throw Error('请先修改文件内容。');
    const bytes = zipSync(updated, { level: 6 });
    if (bytes.length > MAX_DOCUMENT_DEMO_BYTES) throw Error('生成的文件超过网页编辑的 8 MiB 上限。');
    const mime = kind === 'word' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' :
      'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    const contents = new Uint8Array(bytes.length);
    contents.set(bytes);
    return { original: new Blob([contents], { type: mime }), officePreview };
  } };
}
