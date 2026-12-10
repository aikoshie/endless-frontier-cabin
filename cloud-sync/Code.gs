/**
 * 無盡邊境與小屋（Endless Frontier & Cabin 3D）— Phase 3 雲端存檔與長期記憶庫後端
 * ----------------------------------------------------------------------------
 * 使用方式（3 步驟部署，約 1 分鐘）：
 * 1. 打開你的「無盡邊境與小屋 — 雲端記憶庫」Google 試算表
 *    → 上方選單點「擴充功能」→「Apps Script」
 * 2. 將本檔案全文貼上覆蓋編輯器中的內容，並把下方 SYNC_TOKEN 改成你自訂的密鑰
 *    （例如 'my-frontier-2026-secret'），按 Cmd/Ctrl + S 儲存
 * 3. 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」：
 *    - 執行身分：我（你的 Google 帳號）
 *    - 誰可以存取：所有人（所有讀寫都會先通過 SYNC_TOKEN 驗證！）
 *    → 按「部署」並完成授權，複製「網頁應用程式網址（結尾為 /exec）」
 *    → 回到遊戲「💾 存檔 → ☁️ Google Sheets 雲端同步」貼上網址與密鑰即可！
 *
 * 注意：日後修改此程式碼，請點「部署 → 管理部署作業 → 編輯 → 版本選【建立新版本】→ 部署」才會生效。
 */

// ★★★ 請務必改成你自己的私密通行密鑰（中英文數字皆可，勿與他人分享）★★★
const SYNC_TOKEN = 'CHANGE_ME_TO_YOUR_SECRET_TOKEN';

// 單一試算表儲存格上限 50,000 字元，保守切分 45,000 × 3 欄（最高 135,000 字元）
const CHUNK_SIZE = 45000;
const MAX_CHUNKS = 3;
const PHASE_LABELS = ['晨光', '白晝', '薄暮', '深林夜'];

const SHEETS = {
  LATEST: {
    name: 'LatestSave',
    headers: [
      'slot_id', 'updated_at', 'day', 'phase', 'pos',
      'hp', 'stamina', 'sanity',
      'structures_count', 'landmarks_count', 'active_tags_count', 'client_id',
      'save_json', 'save_json_2', 'save_json_3'
    ]
  },
  LOG: {
    name: 'WorldLog',
    headers: ['timestamp', 'slot_id', 'day', 'pos', 'summary', 'tags', 'source']
  },
  TAGS: {
    name: 'WorldTags',
    headers: ['slot_id', 'tag_id', 'tag', 'weight', 'status', 'first_seen_day', 'updated_at']
  },
  MAP: {
    name: 'FrontierMap',
    headers: ['slot_id', 'coord', 'biome', 'tile_name', 'structure', 'landmark3d', 'visited_count', 'note', 'updated_at']
  }
};

function getExpectedToken_() {
  const fromProp = PropertiesService.getScriptProperties().getProperty('SYNC_TOKEN');
  return String(fromProp || SYNC_TOKEN || '').trim();
}

function verifyToken_(provided) {
  const expected = getExpectedToken_();
  if (!expected || expected === 'CHANGE_ME_TO_YOUR_SECRET_TOKEN') {
    return {
      ok: false,
      error: '尚未設定自訂密鑰！請回到 Apps Script 將 SYNC_TOKEN 改成你自己的密鑰並建立新版本重新部署。'
    };
  }
  if (String(provided || '').trim() !== expected) {
    return { ok: false, error: '同步密鑰（Sync Token）驗證失敗，請確認遊戲設定與 Apps Script 一致。' };
  }
  return { ok: true };
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatPos_(pos) {
  if (pos && typeof pos === 'object' && !Array.isArray(pos)) {
    return Number(pos.x || 0) + ',' + Number(pos.y || 0);
  }
  if (Array.isArray(pos) && pos.length >= 2) {
    return Number(pos[0] || 0) + ',' + Number(pos[1] || 0);
  }
  return '0,0';
}

function formatPhase_(meta) {
  const idx = Number(meta && meta.phaseIndex);
  if (Number.isFinite(idx) && idx >= 0 && idx < PHASE_LABELS.length) {
    return PHASE_LABELS[idx];
  }
  return String((meta && meta.phase) || '晨光');
}

function ensureSheet_(ss, spec) {
  let sheet = ss.getSheetByName(spec.name);
  if (!sheet) {
    sheet = ss.insertSheet(spec.name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, spec.headers.length).setValues([spec.headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function findSlotRow_(latestSheet, slotId) {
  const lastRow = latestSheet.getLastRow();
  if (lastRow < 2) return null;
  const rows = latestSheet.getRange(2, 1, lastRow - 1, SHEETS.LATEST.headers.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === slotId) {
      const rawJson = String(rows[i][12] || '') + String(rows[i][13] || '') + String(rows[i][14] || '');
      let parsed = null;
      try { parsed = rawJson ? JSON.parse(rawJson) : null; } catch (e) { parsed = null; }
      return {
        rowIndex: i + 2,
        slotId: String(rows[i][0] || ''),
        updatedAt: String(rows[i][1] || ''),
        day: Number(rows[i][2] || 1),
        phase: String(rows[i][3] || ''),
        pos: String(rows[i][4] || '0,0'),
        clientId: String(rows[i][11] || ''),
        save: parsed
      };
    }
  }
  return null;
}

function listAllSlots_(latestSheet) {
  const lastRow = latestSheet.getLastRow();
  if (lastRow < 2) return [];
  const rows = latestSheet.getRange(2, 1, lastRow - 1, 12).getValues();
  return rows
    .filter(function (r) { return String(r[0] || '').trim() !== ''; })
    .map(function (r) {
      return {
        slotId: String(r[0] || ''),
        updatedAt: String(r[1] || ''),
        day: Number(r[2] || 1),
        phase: String(r[3] || ''),
        pos: String(r[4] || '0,0'),
        structuresCount: Number(r[8] || 0),
        landmarksCount: Number(r[9] || 0),
        activeTagsCount: Number(r[10] || 0)
      };
    });
}

/**
 * GET 端點：ping（測試連線）、load（讀取存檔）、slots（列出存檔槽）
 * 純查詢參數不觸發瀏覽器 CORS OPTIONS 預檢
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const auth = verifyToken_(params.token);
    if (!auth.ok) return jsonOut_(auth);

    const action = String(params.action || 'ping').trim();
    const slotId = String(params.slot || 'main').trim() || 'main';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const latestSheet = ensureSheet_(ss, SHEETS.LATEST);

    if (action === 'ping') {
      const existing = findSlotRow_(latestSheet, slotId);
      return jsonOut_({
        ok: true,
        action: 'ping',
        spreadsheetName: ss.getName(),
        slot: slotId,
        hasSave: Boolean(existing && existing.save),
        cloudUpdatedAt: existing ? existing.updatedAt : null,
        cloudDay: existing ? existing.day : null,
        slots: listAllSlots_(latestSheet),
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'slots') {
      return jsonOut_({
        ok: true,
        action: 'slots',
        spreadsheetName: ss.getName(),
        slots: listAllSlots_(latestSheet)
      });
    }

    if (action === 'load') {
      const existing = findSlotRow_(latestSheet, slotId);
      if (!existing || !existing.save) {
        return jsonOut_({
          ok: true,
          action: 'load',
          slot: slotId,
          hasSave: false,
          cloudUpdatedAt: null,
          save: null
        });
      }
      return jsonOut_({
        ok: true,
        action: 'load',
        slot: slotId,
        hasSave: true,
        cloudUpdatedAt: existing.updatedAt,
        cloudClientId: existing.clientId,
        save: existing.save
      });
    }

    return jsonOut_({ ok: false, error: '未知的 GET action：' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Apps Script 執行錯誤：' + String(err && err.message ? err.message : err) });
  }
}

/**
 * POST 端點：save（儲存完整世界狀態，並同步 WorldLog / WorldTags / FrontierMap）
 * 前端以 Content-Type: text/plain;charset=utf-8 送出 JSON 字串，避開 GAS CORS OPTIONS 限制
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);
    const auth = verifyToken_(payload.token);
    if (!auth.ok) return jsonOut_(auth);

    const action = String(payload.action || 'save').trim();
    if (action !== 'save') {
      return jsonOut_({ ok: false, error: '未知的 POST action：' + action });
    }

    const saveObj = payload.save;
    if (!saveObj || !saveObj.meta || !saveObj.player || !saveObj.map || !Array.isArray(saveObj.inventory)) {
      return jsonOut_({ ok: false, error: '存檔結構無效，缺少 meta / player / map / inventory 欄位。' });
    }

    const slotId = String(payload.slot || 'main').trim() || 'main';
    const clientId = String(payload.clientId || 'unknown').trim().slice(0, 48);
    const baseUpdatedAt = String(payload.baseUpdatedAt || '').trim();
    const force = Boolean(payload.force);

    lock.waitLock(12000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const latestSheet = ensureSheet_(ss, SHEETS.LATEST);
    const existing = findSlotRow_(latestSheet, slotId);

    // 跨裝置衝突保護：其他裝置若有更新的雲端存檔，且非強制覆蓋，先回報衝突避免資料覆寫
    if (
      existing &&
      existing.updatedAt &&
      !force &&
      existing.clientId &&
      existing.clientId !== clientId &&
      baseUpdatedAt !== existing.updatedAt &&
      existing.updatedAt > baseUpdatedAt
    ) {
      return jsonOut_({
        ok: false,
        conflict: true,
        error: '偵測到其他裝置已上傳較新進度，已暫停覆蓋以保護你的存檔。',
        slot: slotId,
        cloudUpdatedAt: existing.updatedAt,
        cloudClientId: existing.clientId,
        cloudDay: existing.day,
        cloudSave: existing.save
      });
    }

    const serverUpdatedAt = new Date().toISOString();
    saveObj.meta.updatedAt = serverUpdatedAt;

    let serialized = JSON.stringify(saveObj);
    if (serialized.length > CHUNK_SIZE * MAX_CHUNKS && Array.isArray(saveObj.journal) && saveObj.journal.length > 40) {
      const trimmed = JSON.parse(serialized);
      trimmed.journal = trimmed.journal.slice(0, 40);
      serialized = JSON.stringify(trimmed);
    }
    if (serialized.length > CHUNK_SIZE * MAX_CHUNKS) {
      return jsonOut_({ ok: false, error: '存檔大小超過試算表容量上限（135,000 字元）。' });
    }

    const c1 = serialized.slice(0, CHUNK_SIZE);
    const c2 = serialized.slice(CHUNK_SIZE, CHUNK_SIZE * 2);
    const c3 = serialized.slice(CHUNK_SIZE * 2, CHUNK_SIZE * 3);

    const mapKeys = Object.keys(saveObj.map || {});
    let structuresCount = 0;
    let landmarksCount = 0;
    for (let i = 0; i < mapKeys.length; i++) {
      const t = saveObj.map[mapKeys[i]];
      if (t && t.structure) structuresCount++;
      if (t && t.landmark3d && t.landmark3d !== 'none') landmarksCount++;
    }

    const tags = Array.isArray(saveObj.worldTags) ? saveObj.worldTags : [];
    const activeTagsCount = tags.filter(function (tg) { return tg && !tg.resolved; }).length;
    const posStr = formatPos_(saveObj.player.pos);
    const phaseLabel = formatPhase_(saveObj.meta);

    const rowData = [
      slotId,
      serverUpdatedAt,
      Number(saveObj.meta.day || 1),
      phaseLabel,
      posStr,
      Number(saveObj.player.hp || 0),
      Number(saveObj.player.stamina || 0),
      Number(saveObj.player.sanity || 0),
      structuresCount,
      landmarksCount,
      activeTagsCount,
      clientId,
      c1,
      c2,
      c3
    ];

    if (existing) {
      latestSheet.getRange(existing.rowIndex, 1, 1, rowData.length).setValues([rowData]);
    } else {
      latestSheet.appendRow(rowData);
    }

    // 同步三個可讀分頁（冒險編年史 / 因果標籤 / 荒野地標一覽）
    syncWorldLog_(ss, slotId, saveObj, serverUpdatedAt, String(payload.source || 'auto'));
    syncWorldTags_(ss, slotId, tags, serverUpdatedAt);
    syncFrontierMap_(ss, slotId, saveObj.map || {}, serverUpdatedAt);

    return jsonOut_({
      ok: true,
      action: 'save',
      slot: slotId,
      cloudUpdatedAt: serverUpdatedAt,
      bytes: serialized.length,
      stats: {
        day: Number(saveObj.meta.day || 1),
        discoveredTiles: mapKeys.length,
        structuresCount: structuresCount,
        landmarksCount: landmarksCount,
        activeTagsCount: activeTagsCount
      }
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: '雲端存檔失敗：' + String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function syncWorldLog_(ss, slotId, saveObj, nowIso, source) {
  const journal = Array.isArray(saveObj.journal) ? saveObj.journal : [];
  if (journal.length === 0) return;

  const logSheet = ensureSheet_(ss, SHEETS.LOG);
  const lastRow = logSheet.getLastRow();
  const seen = {};

  if (lastRow >= 2) {
    const start = Math.max(2, lastRow - 399);
    const existing = logSheet.getRange(start, 1, lastRow - start + 1, 5).getValues();
    for (let i = 0; i < existing.length; i++) {
      const key = String(existing[i][1]) + '|' + String(existing[i][2]) + '|' + String(existing[i][3]) + '|' + String(existing[i][4] || '').slice(0, 80);
      seen[key] = true;
    }
  }

  // 前端 journal 為新到舊（unshift），這裡反向遍歷讓雲端編年史依時間順序累加
  const toAppend = [];
  for (let i = journal.length - 1; i >= 0; i--) {
    const entry = journal[i];
    if (!entry || !entry.summary) continue;
    const day = Number(entry.day || saveObj.meta.day || 1);
    const pos = String(entry.pos || formatPos_(saveObj.player.pos));
    const summary = String(entry.summary || '').slice(0, 500);
    const tagsStr = Array.isArray(entry.tags) ? entry.tags.join(' ') : String(entry.tags || '');
    const key = slotId + '|' + day + '|' + pos + '|' + summary.slice(0, 80);
    if (!seen[key]) {
      seen[key] = true;
      toAppend.push([nowIso, slotId, day, pos, summary, tagsStr, source]);
    }
  }

  if (toAppend.length > 0) {
    logSheet.getRange(logSheet.getLastRow() + 1, 1, toAppend.length, SHEETS.LOG.headers.length).setValues(toAppend);
  }
}

function replaceSlotRows_(sheet, numCols, slotId, newRows) {
  const lastRow = sheet.getLastRow();
  let kept = [];
  if (lastRow >= 2) {
    const all = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
    kept = all.filter(function (r) { return String(r[0] || '').trim() !== slotId; });
  }
  const combined = kept.concat(newRows);
  if (combined.length > 0) {
    sheet.getRange(2, 1, combined.length, numCols).setValues(combined);
  }
  const newLastRow = 1 + combined.length;
  if (lastRow > newLastRow) {
    sheet.getRange(newLastRow + 1, 1, lastRow - newLastRow, numCols).clearContent();
  }
}

function syncWorldTags_(ss, slotId, tags, nowIso) {
  const sheet = ensureSheet_(ss, SHEETS.TAGS);
  const rows = tags.map(function (tg) {
    return [
      slotId,
      String(tg.id || ''),
      String(tg.tag || ''),
      Number(tg.weight || 1),
      tg.resolved ? 'resolved' : 'active',
      Number(tg.day || 1),
      nowIso
    ];
  });
  replaceSlotRows_(sheet, SHEETS.TAGS.headers.length, slotId, rows);
}

function syncFrontierMap_(ss, slotId, mapObj, nowIso) {
  const sheet = ensureSheet_(ss, SHEETS.MAP);
  const coords = Object.keys(mapObj).sort();
  const rows = coords.map(function (k) {
    const t = mapObj[k] || {};
    const lm = (t.landmark3d && t.landmark3d !== 'none') ? String(t.landmark3d) : '';
    return [
      slotId,
      k,
      String(t.biome || ''),
      String(t.name || ''),
      String(t.structure || ''),
      lm,
      Number(t.visited || 0),
      String(t.note || '').slice(0, 200),
      nowIso
    ];
  });
  replaceSlotRows_(sheet, SHEETS.MAP.headers.length, slotId, rows);
}
