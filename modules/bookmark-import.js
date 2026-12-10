// 37°NAV — 浏览器书签 HTML 一键导入（支持 Chrome / Edge / Firefox / Safari 导出的 bookmarks.html）
import { Store } from './storage.js';
import { generateId } from './utils.js';

const WRAPPER_FOLDERS = new Set([
  'bookmarks', 'bookmarks bar', 'bookmarks toolbar', 'bookmarks menu',
  'other bookmarks', 'favorites', 'favorites bar', 'mobile bookmarks',
  '书签栏', '收藏夹栏', '收藏夹', '书签菜单', '其他书签', '移动设备书签',
]);

const MAX_NEW_GROUPS = 12;
const MAX_ITEMS_PER_GROUP = 36;

function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.href;
  } catch {
    return '';
  }
}

function cleanTitle(raw, url) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (s) return s.slice(0, 48);
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '未命名站点';
  }
}

export function parseBookmarksHtml(htmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(htmlText || ''), 'text/html');
  const buckets = new Map(); // folderName -> [{ title, url }]

  const addLink = (folderName, title, url) => {
    const safeUrl = normalizeUrl(url);
    if (!safeUrl) return;
    const key = folderName || '导入书签';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ title: cleanTitle(title, safeUrl), url: safeUrl });
  };

  function walkDl(dlNode, currentFolder) {
    if (!dlNode) return;
    const children = Array.from(dlNode.children || []);
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      const tag = node.tagName;

      if (tag === 'DT') {
        const h3 = node.querySelector(':scope > H3');
        const link = node.querySelector(':scope > A');
        const nestedDl = node.querySelector(':scope > DL');

        if (h3) {
          const rawName = (h3.textContent || '').replace(/\s+/g, ' ').trim();
          const isWrapper = WRAPPER_FOLDERS.has(rawName.toLowerCase());
          const nextFolder = isWrapper ? currentFolder : (rawName.slice(0, 16) || currentFolder);
          if (nestedDl) {
            walkDl(nestedDl, nextFolder);
          } else if (children[i + 1]?.tagName === 'DL') {
            walkDl(children[i + 1], nextFolder);
            i++;
          }
        } else if (link) {
          addLink(currentFolder, link.textContent, link.getAttribute('href'));
        }
      } else if (tag === 'DL') {
        walkDl(node, currentFolder);
      } else if (tag === 'P') {
        walkDl(node, currentFolder);
      }
    }
  }

  const rootDl = doc.querySelector('DL');
  if (rootDl) {
    walkDl(rootDl, '');
  } else {
    // 兜底：若 HTML 结构非标准 Netscape，直接抓取所有有效 <a>
    doc.querySelectorAll('a[href]').forEach((a) => {
      addLink('导入书签', a.textContent, a.getAttribute('href'));
    });
  }

  return [...buckets.entries()]
    .map(([name, items]) => ({ name, items }))
    .filter((g) => g.items.length > 0);
}

export async function importBookmarksHtmlText(htmlText) {
  const parsedGroups = parseBookmarksHtml(htmlText);
  if (!parsedGroups.length) {
    throw new Error('未在文件中解析到有效的网页书签，请确认上传的是浏览器导出的 bookmarks.html');
  }

  const existing = (await Store.getAtomGroups()) || [];
  const nextGroups = Array.isArray(existing) ? existing.map((g) => ({ ...g, items: [...(g.items || [])] })) : [];

  // 收集已有 URL 避免重复导入
  const seenUrls = new Set();
  const collectSeen = (items) => {
    (items || []).forEach((it) => {
      if (!it) return;
      if (it.type === 'folder' && Array.isArray(it.items)) collectSeen(it.items);
      else if (it.url) seenUrls.add(it.url.toLowerCase());
    });
  };
  nextGroups.forEach((g) => collectSeen(g.items));

  let addedGroups = 0;
  let addedLinks = 0;
  let skippedDup = 0;
  const cols = 6;

  for (const grp of parsedGroups) {
    const freshLinks = [];
    for (const item of grp.items) {
      const key = item.url.toLowerCase();
      if (seenUrls.has(key)) {
        skippedDup++;
        continue;
      }
      seenUrls.add(key);
      freshLinks.push(item);
      if (freshLinks.length >= MAX_ITEMS_PER_GROUP) break;
    }
    if (!freshLinks.length) continue;

    // 优先合并进同名分类，否则新建分类
    let targetGroup = nextGroups.find((g) => g.name === grp.name);
    if (!targetGroup) {
      if (addedGroups >= MAX_NEW_GROUPS) {
        targetGroup = nextGroups.find((g) => g.name === '导入书签');
        if (!targetGroup) {
          targetGroup = { id: generateId(), name: '导入书签', icon: 'bookmark', items: [] };
          nextGroups.push(targetGroup);
          addedGroups++;
        }
      } else {
        targetGroup = { id: generateId(), name: grp.name, icon: 'folder', items: [] };
        nextGroups.push(targetGroup);
        addedGroups++;
      }
    }

    const baseIndex = targetGroup.items.length;
    freshLinks.forEach((link, idx) => {
      const slot = baseIndex + idx;
      targetGroup.items.push({
        id: generateId(),
        type: 'link',
        title: link.title,
        url: link.url,
        col: slot % cols,
        row: Math.floor(slot / cols),
        w: 1,
        h: 1,
      });
      addedLinks++;
    });
  }

  if (addedLinks === 0) {
    return { addedGroups: 0, addedLinks: 0, skippedDup };
  }

  await Store.setAtomGroups(nextGroups);
  return { addedGroups, addedLinks, skippedDup };
}

export function pickAndImportBookmarksFile() {
  return new Promise((resolve, reject) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.html,.htm,text/html';
    inp.style.display = 'none';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      inp.remove();
      if (!file) { resolve(null); return; }
      try {
        const text = await file.text();
        const stats = await importBookmarksHtmlText(text);
        resolve(stats);
      } catch (err) {
        reject(err);
      }
    });
    document.body.appendChild(inp);
    inp.click();
  });
}
