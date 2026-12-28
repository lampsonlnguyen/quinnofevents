/**
 * Quinn of Events: website form automation. Runs inside Quinn's own Google account.
 *
 * When someone sends a form on the website, this script:
 *   1. adds them to the "Leads" tab of this spreadsheet
 *   2. emails Quinn all the answers (Reply goes to the couple)
 *   3. sends the couple a thank-you email
 * Every morning it also lists any lead still marked "New" after two days.
 *
 * First time: choose "setup" at the top, press Run, and approve access.
 *
 * The next line limits the script to this one spreadsheet.
 * @OnlyCurrentDoc
 */

// ---------- Things Quinn may want to change ----------

const SETTINGS = {
  businessEmail: 'qphamevents@gmail.com',
  businessName: 'Quinn of Events',
  phone: '(949) 247-1973',
  website: 'https://quinnofevents.com',
  timeZone: 'America/Los_Angeles',
  remindAfterDays: 2,
  reminderHour: 9,
  maxRepliesPerDay: 20, // protects Quinn's Gmail if a spammer finds the form
};

// The thank-you email. {name} becomes their name.
const THANK_YOU = {
  questionnaire: {
    subject: 'I got your wedding questionnaire!',
    lines: [
      'Hi {name},',
      'Thank you for telling me about your wedding, and congratulations! I got your questionnaire. I’ll read through it and get back to you about your quote.',
      'If anything changes or you think of something else, just reply to this email.',
    ],
  },
  contact: {
    subject: 'I got your message!',
    lines: [
      'Hi {name},',
      'Thank you for reaching out! I got your message, and I’ll check your date and get back to you.',
      'If you’d like to tell me more about your wedding, you can fill in my questionnaire: ' + SETTINGS.website + '/questionnaire',
    ],
  },
};

const STATUSES = ['New', 'Contacted', 'Quoted', 'Booked', 'Not a fit'];

// ---------- No need to change anything below ----------

const TAB = 'Leads';
const HEADERS = ['Status', 'Received', 'Name', 'Partner', 'Email', 'Phone', 'Event date', 'Guests', 'My notes',
  'Form', 'All answers', 'Thank-you email', 'Reminded', 'ID'];
const LABELS = { name: 'Name', email: 'Email', event_date: 'Event date', guests: 'Guests', message: 'Message' };

/** Run once. Safe to run again. */
function setup() {
  const me = Session.getEffectiveUser().getEmail();
  if (me.toLowerCase() !== SETTINGS.businessEmail) {
    throw new Error('You are signed in as ' + me + '. Please sign in as ' + SETTINGS.businessEmail + ' and run setup again.');
  }
  const book = SpreadsheetApp.getActiveSpreadsheet();
  book.setSpreadsheetTimeZone(SETTINGS.timeZone);
  const sheet = leadsSheet_();
  const cols = columns_(sheet);
  const rows = sheet.getMaxRows() - 1;
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight('bold').setBackground('#f6c9df');
  sheet.getRange(2, cols['Status'], rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  sheet.getRange(2, cols['Received'], rows, 1).setNumberFormat('mmm d, yyyy h:mm am/pm');
  sheet.getRange(2, cols['Reminded'], rows, 1).setNumberFormat('mmm d, yyyy');
  sheet.setColumnWidth(cols['All answers'], 380);
  sheet.setColumnWidth(cols['My notes'], 220);
  sheet.hideColumns(cols['ID']);

  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'remindQuinn'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('remindQuinn').timeBased().everyDays(1)
    .atHour(SETTINGS.reminderHour).inTimezone(SETTINGS.timeZone).create();

  MailApp.sendEmail({
    to: SETTINGS.businessEmail,
    name: SETTINGS.businessName,
    subject: 'Setup worked',
    body: 'Your Leads sheet is ready, and this account can send email.\n\nNext step: Deploy > New deployment > Web app.\n\n' + book.getUrl(),
  });
}

/** Opening the web app address in a browser shows whether it can reach the sheet. */
function doGet() {
  let message;
  try {
    leadsSheet_();
    message = 'Ready. The website can use this address.';
  } catch (error) {
    message = 'Not ready: ' + error.message;
  }
  return ContentService.createTextOutput(message);
}

/** The website sends every form here. */
function doPost(event) {
  let result;
  try {
    result = receive_(JSON.parse(event.postData.contents));
  } catch (error) {
    console.error(error);
    result = { ok: false };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

/** "ok" means Quinn has been emailed. Otherwise the website sends the form to Formspree instead. */
function receive_(data) {
  if (data.trap) return { ok: true, replied: false }; // hidden box that only bots fill in
  const lead = readLead_(data);
  if (!lead) return { ok: false };

  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (cache.get(lead.id)) return { ok: true, replied: cache.get(lead.id) === 'replied' };

    let row = 0;
    let reply = 'Not sent';
    try {
      const sheet = leadsSheet_();
      row = findRow_(sheet, lead.id) || addRow_(sheet, lead);
      reply = whyNoReply_(sheet, lead) || 'OK';
    } catch (error) {
      console.error('Could not save to the sheet', error);
    }

    emailQuinn_(lead, row > 0);
    cache.put(lead.id, 'notified', 21600);

    // From here on Quinn has the answers, so a problem must not make the website send them twice.
    let replied = false;
    try {
      if (reply === 'OK') {
        thank_(lead);
        replied = true;
        reply = 'Sent';
        cache.put(lead.id, 'replied', 21600);
      }
      if (row) {
        const sheet = leadsSheet_();
        sheet.getRange(row, columns_(sheet)['Thank-you email']).setValue(reply);
      }
    } catch (error) {
      console.error('Could not finish the thank-you email', error);
    }
    return { ok: true, replied: replied };
  } finally {
    lock.releaseLock();
  }
}

function readLead_(data) {
  if (!data || !Array.isArray(data.fields) || !/^[\w-]{8,64}$/.test(data.id || '')) return null;
  const fields = data.fields.slice(0, 60).map(function (pair) {
    const label = String(pair[0]).replace(/\s+/g, ' ').slice(0, 80);
    return [LABELS[label] || label, prettyDate_(String(pair[1]).trim().slice(0, 4000))];
  }).filter(function (pair) { return pair[1]; });
  const get = function (label) {
    const found = fields.filter(function (pair) { return pair[0].toLowerCase() === label.toLowerCase(); })[0];
    return found ? found[1].replace(/\s+/g, ' ').slice(0, 200) : '';
  };
  const lead = {
    id: data.id,
    form: data.form === 'questionnaire' ? 'questionnaire' : 'contact',
    fields: fields,
    name: get('Name'),
    partner: get('Fiancé(e)'),
    email: get('Email'),
    phone: get('Phone'),
    date: get('Wedding date') || get('Event date'),
    guests: get('Estimated guest count') || get('Guests'),
  };
  return lead.name && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(lead.email) ? lead : null;
}

function prettyDate_(value) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return d ? new Date(d[1], d[2] - 1, d[3], 12)
    .toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : value;
}

// ---------- Spreadsheet ----------

function leadsSheet_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName(TAB) || book.insertSheet(TAB);
  const last = sheet.getLastColumn();
  const have = last ? sheet.getRange(1, 1, 1, last).getValues()[0] : [];
  const missing = HEADERS.filter(function (h) { return have.indexOf(h) < 0; });
  if (missing.length) sheet.getRange(1, last + 1, 1, missing.length).setValues([missing]);
  return sheet;
}

/** Finds columns by their titles, so Quinn can reorder them or add her own. */
function columns_(sheet) {
  const cols = {};
  sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .forEach(function (title, i) { cols[title] = i + 1; });
  return cols;
}

function table_(sheet) {
  const rows = sheet.getLastRow() - 1;
  return rows > 0 ? sheet.getRange(2, 1, rows, sheet.getLastColumn()).getValues() : [];
}

function findRow_(sheet, id) {
  const col = columns_(sheet)['ID'] - 1;
  for (let i = 0, rows = table_(sheet); i < rows.length; i++) if (rows[i][col] === id) return i + 2;
  return 0;
}

function addRow_(sheet, lead) {
  // The leading ' keeps answers as plain text, so nobody can slip a formula into the sheet
  const text = function (value) { return value ? "'" + value : ''; };
  const values = {
    'Status': 'New',
    'Received': new Date(),
    'Name': text(lead.name),
    'Partner': text(lead.partner),
    'Email': text(lead.email),
    'Phone': text(lead.phone),
    'Event date': text(lead.date),
    'Guests': text(lead.guests),
    'Form': lead.form === 'questionnaire' ? 'Questionnaire' : 'Contact form',
    'All answers': text(asText_(lead.fields).slice(0, 45000)),
    'ID': text(lead.id),
  };
  const cols = columns_(sheet);
  const row = [];
  for (let i = 0; i < sheet.getLastColumn(); i++) row.push('');
  Object.keys(values).forEach(function (title) { row[cols[title] - 1] = values[title]; });
  const at = sheet.getLastRow() + 1;
  if (at > sheet.getMaxRows()) sheet.insertRowAfter(at - 1);
  sheet.getRange(at, 1, 1, row.length).setValues([row]);
  return at;
}

/** Limits thank-you emails, so the form can't be used to send junk from Quinn's address. */
function whyNoReply_(sheet, lead) {
  const cols = columns_(sheet);
  const since = Date.now() - 24 * 3600 * 1000;
  const recent = table_(sheet).filter(function (row) {
    return row[cols['Thank-you email'] - 1] === 'Sent' && new Date(row[cols['Received'] - 1]).getTime() > since;
  });
  if (recent.length >= SETTINGS.maxRepliesPerDay) return 'Not sent: daily limit';
  const same = recent.filter(function (row) {
    return String(row[cols['Email'] - 1]).toLowerCase() === lead.email.toLowerCase();
  });
  if (same.length >= 2) return 'Not sent: already emailed twice today';
  if (MailApp.getRemainingDailyQuota() < 20) return 'Not sent: saving email for Quinn';
  return '';
}

// ---------- Email ----------

function emailQuinn_(lead, saved) {
  const who = lead.name + (lead.partner ? ' & ' + lead.partner : '');
  const what = lead.form === 'questionnaire' ? 'Wedding questionnaire: ' : 'Date check: ';
  const link = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  const note = saved ? 'Saved in your Leads sheet: ' + link : 'This one couldn’t be saved in your Leads sheet, so please add it by hand: ' + link;
  MailApp.sendEmail({
    to: SETTINGS.businessEmail,
    name: 'Quinn of Events website',
    replyTo: lead.email,
    subject: (what + who + (lead.date ? ', ' + lead.date : '')).slice(0, 200),
    body: asText_(lead.fields) + '\n\n' + note + '\nReply to this email to answer ' + lead.name + '.',
    htmlBody: page_(heading_(who) + asTable_(lead.fields) +
      paragraph_(saved ? '<a href="' + link + '" style="color:#9c3f78">Open your Leads sheet</a>' : escape_(note)) +
      paragraph_('Reply to this email to answer ' + escape_(lead.name) + '.')),
  });
}

function thank_(lead) {
  const email = THANK_YOU[lead.form];
  const name = hasLink_(lead.name) || lead.name.length > 60 ? 'there' : lead.name.split(' ')[0];
  const lines = email.lines.map(function (line) { return line.replace('{name}', function () { return name; }); });
  // Spammers would use the form to email links to strangers, so answers with links aren't copied back
  const copy = lead.form === 'questionnaire' && !hasLink_(asText_(lead.fields.filter(function (pair) { return pair[1] !== lead.email; })));
  const sign = ['Quinn', SETTINGS.businessName, SETTINGS.phone, SETTINGS.website];
  MailApp.sendEmail({
    to: lead.email,
    name: SETTINGS.businessName,
    replyTo: SETTINGS.businessEmail,
    subject: email.subject,
    body: lines.join('\n\n') + '\n\n' + sign.join('\n') + (copy ? '\n\nYour answers\n\n' + asText_(lead.fields) : ''),
    htmlBody: page_(lines.map(function (line) {
      return paragraph_(escape_(line).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" style="color:#9c3f78">$1</a>'));
    }).join('') +
      '<p style="margin:24px 0 4px;font:italic 26px Georgia,serif;color:#9c3f78">Quinn</p>' +
      '<p style="margin:0">' + escape_(SETTINGS.businessName) + '<br>' + escape_(SETTINGS.phone) +
      '<br><a href="' + SETTINGS.website + '" style="color:#9c3f78">' + SETTINGS.website.replace('https://', '') + '</a></p>' +
      (copy ? '<div style="margin-top:32px;border-top:1px solid #f3d3e4;padding-top:8px">' + heading_('Your answers') + asTable_(lead.fields) + '</div>' : '')),
  });
}

/** Runs every morning: one email listing the leads Quinn hasn't got to yet. */
function remindQuinn() {
  const sheet = leadsSheet_();
  const cols = columns_(sheet);
  const cutoff = Date.now() - SETTINGS.remindAfterDays * 24 * 3600 * 1000;
  const waiting = [];
  table_(sheet).forEach(function (row, i) {
    const received = row[cols['Received'] - 1];
    if (row[cols['Status'] - 1] !== 'New' || row[cols['Reminded'] - 1] || !received) return;
    if (new Date(received).getTime() > cutoff) return;
    waiting.push({ row: i + 2, fields: [[String(row[cols['Name'] - 1]),
      [row[cols['Event date'] - 1], row[cols['Email'] - 1], row[cols['Phone'] - 1]].filter(String).join('\n')]] });
  });
  if (!waiting.length) return;
  const list = waiting.reduce(function (all, lead) { return all.concat(lead.fields); }, []);
  const link = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  const title = waiting.length === 1 ? list[0][0] + ' is waiting to hear from you' : waiting.length + ' couples are waiting to hear from you';
  const tip = 'Change their status in your Leads sheet once you’ve replied.';
  MailApp.sendEmail({
    to: SETTINGS.businessEmail,
    name: 'Quinn of Events website',
    subject: title.slice(0, 200),
    body: asText_(list) + '\n\n' + tip + '\n' + link,
    htmlBody: page_(heading_(title) + asTable_(list) + paragraph_(tip) +
      paragraph_('<a href="' + link + '" style="color:#9c3f78">Open your Leads sheet</a>')),
  });
  waiting.forEach(function (lead) { sheet.getRange(lead.row, cols['Reminded']).setValue(new Date()); });
}

// ---------- Formatting ----------

function hasLink_(text) { return /https?:|www\.|\b[a-z0-9-]+\.(com|net|org|info|biz|ru|cn|xyz|top|shop|online|site|link|click|io|co|me|ly)\b/i.test(text); }

function asText_(fields) {
  return fields.map(function (pair) { return pair[0] + ': ' + pair[1]; }).join('\n');
}

function escape_(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function paragraph_(html) { return '<p style="margin:0 0 16px">' + html + '</p>'; }

function heading_(text) {
  return '<h2 style="margin:16px 0;font:normal 24px Georgia,serif;color:#2e3740">' + escape_(text) + '</h2>';
}

function asTable_(fields) {
  return '<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 20px">' +
    fields.map(function (pair) {
      return '<tr><td style="padding:10px 0;border-bottom:1px solid #f3d3e4"><span style="font-size:13px;color:#5b6670">' +
        escape_(pair[0]) + '</span><br>' + escape_(pair[1]).replace(/\n/g, '<br>') + '</td></tr>';
    }).join('') + '</table>';
}

function page_(html) {
  return '<div style="background:#fdf4f9;padding:24px 12px"><div style="max-width:560px;margin:0 auto;background:#fff;' +
    'border-top:6px solid #f6c9df;border-radius:8px;padding:28px 24px;font:16px/1.6 Helvetica,Arial,sans-serif;color:#2e3740">' +
    html + '</div></div>';
}
