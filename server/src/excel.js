import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';

export const AUTO_EXCEL_FILE = path.join(DATA_DIR, 'matches.xlsx');

const COLUMNS = [
  { header: 'תאריך ושעה', key: 'date', width: 20 },
  { header: 'צ\'אט', key: 'chatName', width: 26 },
  { header: 'קבוצה', key: 'isGroup', width: 8 },
  { header: 'שולח', key: 'senderName', width: 22 },
  { header: 'טלפון', key: 'senderNumber', width: 16 },
  { header: 'כיוון', key: 'direction', width: 10 },
  { header: 'הודעה', key: 'body', width: 70 },
  { header: 'מילים שנמצאו', key: 'matchedTerms', width: 22 },
];

// Excel has no time zones and ExcelJS writes dates as UTC, so shift to the computer's local time.
function excelLocalDate(ts) {
  const d = new Date(ts * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000);
}

export async function buildWorkbook(rows, sheetName = 'הודעות') {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LeadsMng';
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUMNS;
  for (const m of rows) {
    ws.addRow({
      date: excelLocalDate(m.timestamp),
      chatName: m.chatName,
      isGroup: m.isGroup ? 'כן' : 'לא',
      senderName: m.senderName,
      senderNumber: m.senderNumber,
      direction: m.fromMe ? 'יוצאת' : 'נכנסת',
      body: m.body,
      matchedTerms: (m.matchedTerms || []).join(', '),
    });
  }
  ws.getColumn('date').numFmt = 'dd/mm/yyyy hh:mm';
  ws.getColumn('body').alignment = { wrapText: true, vertical: 'top' };
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF128C7E' } };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNS.length } };
  return wb;
}

/** Rewrites data/matches.xlsx. Writes to a temp file first so an open Excel never sees half a file. */
export async function writeAutoExcel(rows) {
  const wb = await buildWorkbook(rows, 'לידים');
  const tmp = `${AUTO_EXCEL_FILE}.tmp.xlsx`;
  await wb.xlsx.writeFile(tmp);
  try {
    fs.renameSync(tmp, AUTO_EXCEL_FILE);
  } catch (err) {
    // On Windows the rename fails while the file is open in Excel. Keep the temp copy and retry next time.
    console.warn('[excel] could not replace matches.xlsx (is it open in Excel?):', err.code || err.message);
  }
}
