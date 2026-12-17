// deno test mail-bot/test/
import assert from 'node:assert/strict'
import {
  base64urlToBytes,
  companyDomain,
  describeMute,
  findWord,
  muteEntry,
  stopKeyboard,
  subjectKey,
  buildReply,
  bytesToBase64url,
  cardText,
  classify,
  decide,
  emailKeyboard,
  type GmailMessage,
  inboxName,
  isMuted,
  personFor,
  matchRules,
  parseAddress,
  parseAddressList,
  readableBody,
  readEmail,
  refFromEntities,
  parseRules,
  preview,
  shouldSkip,
  similarWords,
  atLocal,
  fmtWhen,
  isQuiet,
  laterKeyboard,
  laterTime,
  loadMark,
  localParts,
  parseQuiet,
  senderEntry,
  senderStatus,
  taggedIds,
  calendarLink,
  deadlineTimes,
  dueLine,
  findDeadline,
  addWorkingHours,
  isNoReply,
  answeredAfter,
  threadHasLabel,
  conversationOf,
  describeSender,
  learnedType,
  TYPE_PREFIX,
  typeKey,
  alertText,
  inboxAlert,
  isGmailHiccup,
  recoveredText,
  dialogue,
  foldText,
  splitSignature,
} from '../supabase/functions/mail-bot/mail.ts'

const b64 = (s: string, charset = 'utf-8') => {
  const bytes = charset === 'windows-1251' ? win1251(s) : new TextEncoder().encode(s)
  return bytesToBase64url(bytes)
}

// Enough of windows-1251 for Cyrillic test text.
function win1251(s: string): Uint8Array {
  return Uint8Array.from([...s].map((ch) => {
    const c = ch.charCodeAt(0)
    if (c >= 0x410 && c <= 0x44f) return c - 0x350
    return c
  }))
}

const message = (over: Partial<GmailMessage> = {}): GmailMessage => ({
  id: '18f0a1b2c3d4e5f6',
  threadId: '18f0a1b2c3d4e000',
  labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PERSONAL'],
  internalDate: String(Date.UTC(2026, 9, 26, 8, 32)),
  payload: {
    mimeType: 'multipart/mixed',
    headers: [
      { name: 'From', value: '"Heather G" <HeatherG@aladdincap.com>' },
      { name: 'To', value: 'info@jolgo.app, "Lambert, Bill" <blambert@aladdincap.com>' },
      { name: 'Cc', value: 'jay@aladdincap.com, info@jolgo.app' },
      { name: 'Subject', value: 'FactorGenie System & TMS Integration <MC#1355817>' },
      { name: 'Message-ID', value: '<abc@mail.aladdincap.com>' },
      { name: 'References', value: '<root@mail.aladdincap.com>' },
    ],
    parts: [
      {
        mimeType: 'multipart/alternative',
        parts: [
          {
            mimeType: 'text/plain',
            headers: [{ name: 'Content-Type', value: 'text/plain; charset="UTF-8"' }],
            body: { data: b64('Hi Erbol,\r\n\r\nFTP details attached.\r\n\r\nOn Mon, Oct 26, 2026 at 10:00 AM Jerry <jerry@x.com>\r\nwrote:\r\n> old quoted stuff') },
          },
          { mimeType: 'text/html', body: { data: b64('<p>ignored when plain exists</p>') } },
        ],
      },
      {
        mimeType: 'image/png',
        filename: 'logo.png',
        headers: [{ name: 'Content-ID', value: '<logo>' }, { name: 'Content-Disposition', value: 'inline' }],
        body: { attachmentId: 'ATT-LOGO', size: 900 },
      },
      {
        mimeType: 'application/pdf',
        filename: 'Rate con #4411.pdf',
        headers: [{ name: 'Content-Disposition', value: 'attachment; filename="Rate con #4411.pdf"' }],
        body: { attachmentId: 'ATT-PDF', size: 52_000 },
      },
    ],
  },
  ...over,
})

Deno.test('addresses parse with names, quotes and commas inside quotes', () => {
  assert.deepEqual(parseAddress('"Heather G" <HeatherG@aladdincap.com>'), {
    email: 'heatherg@aladdincap.com',
    name: 'Heather G',
    label: 'Heather G',
  })
  assert.deepEqual(parseAddress('jerry@grtplains.com').label, 'jerry@grtplains.com')
  assert.deepEqual(
    parseAddressList('a@x.com, "Lambert, Bill" <b@x.com>,c@x.com').map((a) => a.email),
    ['a@x.com', 'b@x.com', 'c@x.com'],
  )
})

Deno.test('readEmail takes the plain part, real attachments and skips inline logos', () => {
  const e = readEmail(message())
  assert.equal(e.from.email, 'heatherg@aladdincap.com')
  assert.equal(e.subject, 'FactorGenie System & TMS Integration <MC#1355817>')
  assert.ok(e.text.startsWith('Hi Erbol'))
  assert.deepEqual(e.attachments.map((a) => a.name), ['Rate con #4411.pdf'])
  assert.equal(e.attachments[0].attachmentId, 'ATT-PDF')
  assert.equal(e.date.toISOString(), '2026-10-26T08:32:00.000Z')
})

Deno.test('readEmail decodes windows-1251 and falls back to HTML', () => {
  const e = readEmail(message({
    payload: {
      mimeType: 'text/html',
      headers: [{ name: 'Content-Type', value: 'text/html; charset=windows-1251' }],
      body: { data: b64('<html><head><style>p{}</style></head><body><p>Привет&nbsp;мир &amp; все</p><div>Строка</div></body></html>', 'windows-1251') },
    },
  }))
  assert.equal(e.text.trim(), 'Привет мир & все\nСтрока')
})

Deno.test('preview cuts quoted history, full text and forwards keep it', () => {
  const e = readEmail(message())
  assert.equal(readableBody(e, true), 'Hi Erbol,\n\nFTP details attached.')
  assert.ok(readableBody(e, false).includes('old quoted stuff'))
  const fw = readEmail(message())
  fw.subject = 'FW: FW: Request for FTP Credentials'
  fw.text = 'FYI\n\nFrom: Support <support@factorgenie.com>\nSent: Friday\n\nHere are the FTP details.'
  assert.ok(readableBody(fw, true).includes('Here are the FTP details.'))
  const ru = readEmail(message())
  ru.text = 'Добрый день, счёт во вложении.\n\n26 окт. 2026 г., в 10:00, Иван <ivan@x.ru> написал:\n> старое'
  assert.equal(readableBody(ru, true), 'Добрый день, счёт во вложении.')
})

Deno.test('trailing spaces go, letters at line ends stay', () => {
  const e = readEmail(message())
  e.text = 'Hola  \nUna factura\u00a0\nTabu\\\nok'
  assert.equal(readableBody(e, false), 'Hola\nUna factura\nTabu\\\nok')
})

Deno.test('shouldSkip keeps inbox mail and drops sent, spam and skipped tabs', () => {
  const skip = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL']
  assert.equal(shouldSkip(['INBOX', 'UNREAD', 'CATEGORY_UPDATES'], skip), false)
  assert.equal(shouldSkip(['INBOX', 'CATEGORY_PROMOTIONS'], skip), true)
  assert.equal(shouldSkip(['SENT', 'INBOX'], skip), true)
  assert.equal(shouldSkip(['UNREAD', 'Label_12'], skip), true)
})

Deno.test('mute matches an address or a whole domain, not lookalikes', () => {
  const muted = ['grtplains.com', 'noreply@cloudflare.com']
  assert.ok(isMuted(muted, 'britta@grtplains.com'))
  assert.ok(isMuted(muted, 'x@mail.grtplains.com'))
  assert.ok(!isMuted(muted, 'x@notgrtplains.com'))
  assert.ok(isMuted(muted, 'noreply@cloudflare.com'))
  assert.ok(!isMuted(muted, 'team@cloudflare.com'))
})

Deno.test('the card, business card look: template, 👤 name, ✉️ address, 📥 inbox, 📝 subject, the message, 🕐 time', () => {
  const e = readEmail(message())
  const link = 'https://mail.google.com/mail/u/info@jolgo.app/#all/' + e.id
  const inbox = { email: 'info@jolgo.app', name: 'Jolgo' }
  const { main, contacts } = splitSignature(readableBody(e, true), e.from.name, e.from.email)
  const t = cardText({ label: '🧾 Invoice / payment', email: e, inbox, link, timeZone: 'Asia/Bishkek', body: main, contacts, fold: true })
  assert.equal(t, [
    '<b>🧾 Invoice / payment</b>',
    '👤 <b>Heather G</b>',
    '✉️ <b>heatherg@aladdincap.com</b>',
    '📥 Jolgo · info@jolgo.app',
    '<a href="' + link + '">📝</a> <code>FactorGenie System &amp; TMS Integration &lt;MC#1355817&gt;</code>',
    '',
    'Hi Erbol,',
    '',
    'FTP details attached.',
    '',
    '🕐 26 Oct, 14:32',
  ].join('\n'))
  // The one Gmail link is on 📝, so a swiped reply still finds the email.
  assert.deepEqual(refFromEntities([{ type: 'text_link', url: link }]), { inbox: 'info@jolgo.app', id: e.id })
  // No template line and no name: the address leads.
  e.from = parseAddress('jerry@grtplains.com')
  const bare = cardText({ label: '', email: e, inbox: { email: 'info@jolgo.app', name: '' }, link, timeZone: 'Asia/Bishkek', body: '' })
  assert.deepEqual(bare.split('\n').slice(0, 2), ['✉️ <b>jerry@grtplains.com</b>', '📥 info@jolgo.app'])
})

Deno.test('the inbox name: the one Gmail has, else the one the email used', () => {
  const e = readEmail(message())
  assert.equal(inboxName('Dan Cargo', 'info@jolgo.app', e), 'Dan Cargo')
  assert.equal(inboxName('', 'blambert@aladdincap.com', e), 'Lambert, Bill')
  assert.equal(inboxName(null, 'info@jolgo.app', e), '')
})

Deno.test('the first lines: quotes cut, one paragraph, clipped; the snippet when there is no text', () => {
  const long = readEmail(message({ payload: { mimeType: 'text/plain', body: { data: b64('Hello team,\n\n' + 'word '.repeat(100)) } } }))
  const p = preview(long, 300)
  assert.ok(p.startsWith('Hello team, word word'), p)
  assert.ok(p.length <= 302 && p.endsWith(' …'), p)
  const empty = readEmail(message({ snippet: 'Your invoice &amp; receipt', payload: { mimeType: 'text/plain' } }))
  assert.equal(preview(empty, 300), 'Your invoice & receipt')
})

Deno.test('▾ More adds time, the words that chose the template and the text, all escaped', () => {
  const e = readEmail(message())
  const t = cardText({
    label: '🧾 Invoice / payment', inbox: { email: 'info@jolgo.app', name: '' }, email: e, link: 'x',
    timeZone: 'Asia/Bishkek', details: true, tags: ['invoice'], body: readableBody(e, true),
  })
  assert.ok(t.endsWith('</code>\n\nHi Erbol,\n\nFTP details attached.\n\n🕐 26 Oct, 14:32 · 🏷 invoice'), t)
})

// Templates on a trucking inbox: [subject, body, sender, files, expected top line or '' = daily list].
const PEOPLE = [
  { entry: 'anna@truckinsure.com', name: 'Anna Lee', note: 'insurance agent' },
  { entry: 'aladdincap.com', name: '', note: '' },
]
const templateCases: [string, string, string, string[], string][] = [
  ['Final notice: policy #A-4411 past due', 'Your premium of $1,850 was due Oct 30.', 'billing@progressive.com', [],
    '🔴 Insurance payment · URGENT'],
  ['Notice of cancellation', 'Your insurance coverage ends on Nov 10.', 'notices@progressive.com', [], '🔴 Insurance · URGENT'],
  ['Premium invoice for policy #4411', 'Please see attached.', 'billing@progressive.com', [], '💰 Insurance payment'],
  ['Оплата страховки за октябрь', 'Счёт во вложении', 'buh@company.kg', [], '💰 Insurance payment'],
  ['Docs', 'see attached', 'jerry@grtplains.com', ['COI_Invoice_4411.pdf'], '💰 Insurance payment'],
  ['Remittance for load #88213', 'Payment of $2,450 was sent by ACH today.', 'ar@broker.com', [], '🧾 Invoice / payment'],
  ['Your receipt from Anthropic', 'Receipt #2117. Read our privacy policy.', 'invoice@mail.anthropic.com', [],
    '🧾 Invoice / payment'],
  ['Your Premium plan invoice', 'Thanks for upgrading. See our refund policy.', 'billing@saas.io', [], '🧾 Invoice / payment'],
  ['Quick question about the new truck', 'Can you send me the VIN?', 'anna@truckinsure.com', [],
    '👑 Anna Lee · insurance agent'],
  ['Policy renewal quote', 'Attached is your quote.', 'anna@truckinsure.com', [], '🛡 Insurance · 👑 Anna Lee'],
  ['Invoice 991', 'Due Friday.', 'anna@truckinsure.com', [], '🧾 Invoice / payment · 👑 Anna Lee'],
  ['Can you call me?', 'About the load.', 'Heather G <heatherg@aladdincap.com>', [], '👑 Heather G'],
  ['Booking confirmed', 'Free cancellation. See our cancellation policy and privacy policy.', 'hotel@booking.com', [], ''],
  ['Lunch tomorrow?', 'Are you free at 1?', 'friend@gmail.com', [], ''],
  // Broker mail: the money and insurance words sit in signatures, footers, load terms and old replies.
  ['RE: Axle Logistics, LLC Rate Confirmation for 3711257',
    'Received, the driver is on the way.\n\nThanks,\nKevin Ellis\nAxle Logistics\nPartnering with Jet Capital if you need factoring?',
    'kevin.ellis@axlelogistics.com', ['image001.jpg'], ''],
  ['Dry Van: WELLAND, ON → VICTORIA, TX | PU TODAY | $2800',
    'Pick up today 14:00 in Welland, deliver Thursday in Victoria. 53ft dry van, no hazmat. Driver must have TWIC. ' +
    'Call me if interested, the shipper is waiting for an answer before noon.\n\nBreanna Kopp\nCarrier Sales\n' +
    '7400 W 132nd St, Overland Park, KS 66210\n\nWWEX PODS / INVOICES / BILLING: afndispatch@example.com',
    'breanna.kopp@em.wwex.com', [], ''],
  ['Re: SPI Logistics - Load documents for load SPT-731186',
    'Got it, thank you!\n\nTo register or to view your pending payments go to https://secure.example.com',
    'scarrion@spi3pl.com', [], ''],
  ['Re: Glade Spring, VA to Amsterdam, NY VIN# 8180-41',
    'Driver will be there at 8.\n\nOn Mon, Nov 2, 2026 at 9:00 AM Grace <graced@lunkerlogistics.com> wrote:\n' +
    '> IF ANY DAMAGE IS FOUND IN THE TRAILER, YOU WILL FORFEIT PAYMENT.',
    'dispatch@rahtrans.com', [], ''],
  ['Hotshot 40ft loads', 'Dedicated lane, 5 loads a week. Truck will be paid for loaded miles and deadhead. Cargo coverage $100k.',
    'peter@rxo.com', [], ''],
  ['Re: IGT Logistics Rate Confirmation for order: 0091544',
    'Pick-up number policy: for security reasons the number is sent only after the driver checks in. TONU if cancelled.',
    'ops@igt.com', [], ''],
  ['You just received a payment from eCapital!💰🎉', 'Hi RAH TRANS INC, a payment was sent to your bank.', 'wallet@ecapital.com',
    [], '🧾 Invoice / payment'],
  ['Hi', 'Thanks!\nInvoice for load 4411 is attached, please pay by Friday.', 'ar@broker.com', [], '🧾 Invoice / payment'],
]

for (const [subject, body, sender, files, expected] of templateCases) {
  Deno.test(`template: "${subject}" → ${expected || 'daily list'}`, () => {
    const e = readEmail(message())
    e.subject = subject
    e.text = body
    e.from = parseAddress(sender)
    e.attachments = files.map((name) => ({ name, mimeType: 'application/pdf', size: 1 }))
    const v = classify(e, PEOPLE, [])
    assert.equal(v.label, expected, JSON.stringify(v))
    assert.equal(v.kind === 'none', expected === '')
  })
}

// Real subjects from the owner's inboxes: load emails, and money emails that must not be taken for them.
const loadSubjects = [
  'ALC Load #8646459 - PAYMENT DELAY - LOAD DOCUMENTATION',
  'Standard Delivery Receipt #0290291',
  'Re: Standard Delivery Receipt #0290291',
  'Question related to PO 38634375 - Scale Ticket & Pics Required',
  'RE: Axle Logistics, LLC Rate Confirmation for 3711257',
  'TQL PO 39042149 eRate Confirmation',
  'Carrier Load Tender LD754137 (Load ID)',
  'Las Vegas, NV to Rocklin, CA 11/3',
  'Dry Van: WELLAND, ON → VICTORIA, TX | PU TODAY | $2800',
  'RANCHO CUCAMONGA, CA >> KANSAS CITY MO - VAN 11/02 1200',
  'Emporia, KS to Laramie, WY Opportunity',
  'San Diego CA to  NC',
  'CA-NV',
  'Invoice for lumper receipt, load 4411',
  'POD and BOL attached',
  'Pick-up tomorrow 8am',
  'Re: ITS PRO # 5097814 / 5085460 - Shippensburg, PA > Hagerstown, MD > Pedricktow',
  'Re: $$$ ITS PRO# (5086723 - 5085940) // EASTVALE, CA > PEDRICKTOWN, NJ // 10/29',
  'Re: 971684 Seattle, WA - Aurora, CO 11/4',
]
const moneySubjects = [
  'You just received a payment from eCapital!💰🎉',
  'Settlement Summary for check date 10/23/2026',
  'City of Markham, IL Invoice# 73000390002-11052026 Reminder',
  'Invoice file of customer 5216686 generated for the billing period',
  'Your eCapital Account Payment History Report',
  'NM TAP - Payment Submission',
  'OK to pay invoice NY office',
  'PAYMENT RECEIVED IN FULL - OK',
  'Final notice: policy #A-4411 past due',
  'Download your statement',
  'P.O. Box change for remittance',
]

Deno.test('load emails are found by their subject; money subjects are not taken for them', () => {
  for (const s of loadSubjects) assert.ok(loadMark(s), s)
  for (const s of moneySubjects) assert.equal(loadMark(s), '', s)
})

Deno.test('the money list: by company domain, parent domains count, free mail by address', () => {
  assert.equal(senderEntry('wallet@ecapital.com'), 'ecapital.com')
  assert.equal(senderEntry('friend@gmail.com'), 'friend@gmail.com')
  const senders = { 'ecapital.com': 'allowed', 'friend@gmail.com': 'denied' }
  assert.equal(senderStatus(senders, 'reports@notify.ecapital.com'), 'allowed')
  assert.equal(senderStatus(senders, 'friend@gmail.com'), 'denied')
  assert.equal(senderStatus(senders, 'other@gmail.com'), undefined)
  assert.equal(senderStatus(senders, 'x@notecapital.com'), undefined)
})

Deno.test('decide: 🔴 and 👑 always, loads never, money only from allowed senders, a new one asked once', () => {
  const email = (subject: string, body: string, sender: string) => {
    const e = readEmail(message())
    e.subject = subject
    e.text = body
    e.from = parseAddress(sender)
    e.attachments = []
    return e
  }
  const people = [{ entry: 'anna@truckinsure.com', name: 'Anna Lee', note: '' }]
  const senders: Record<string, string> = { 'ecapital.com': 'allowed', 'broker.com': 'denied', 'nicusa.com': 'asked' }
  const go = (e: ReturnType<typeof email>) => decide(e, people, [], senders)

  assert.equal(go(email('You just received a payment', 'Hi', 'wallet@ecapital.com')).send, 'chat')
  const fresh = go(email('Invoice file of customer 5216686', 'Attached.', 'pspbilling@citybilling.com'))
  assert.deepEqual([fresh.send, fresh.asking, fresh.sender], ['ask', true, 'citybilling.com'])
  const waiting = go(email('Invoice file of customer 5216687', 'Attached.', 'pspbilling@nicusa.com'))
  assert.deepEqual([waiting.send, waiting.asking], ['list', true])
  assert.equal(go(email('Payment for October', 'Hi', 'ar@broker.com')).send, 'list')
  // A load email stays out even with "payment" and an allowed sender...
  const load = go(email('ALC Load #8646459 - PAYMENT DELAY', 'Docs missing.', 'info@ecapital.com'))
  assert.deepEqual([load.send, load.load], ['list', 'Load #8646459'])
  // ...but urgent insurance and your people come from anyone, loads or not.
  assert.equal(go(email('Notice of cancellation', 'Your insurance ends Nov 10.', 'x@unknown.com')).send, 'chat')
  assert.equal(go(email('Load #4411 question', 'Call me', 'anna@truckinsure.com')).send, 'chat')
  assert.equal(go(email('Lunch?', 'At 1?', 'friend@gmail.com')).send, 'list')
  // The inbox's own words come, except on load emails.
  assert.equal(decide(email('Hi Erbol', 'Erbol, call me', 'x@y.com'), [], ['erbol'], {}).send, 'chat')
  assert.equal(decide(email('Load #12 for Erbol', 'Erbol', 'x@y.com'), [], ['erbol'], {}).send, 'list')
})

Deno.test('a type of email: numbers, dates, month and day names, am/pm, Re: and Fwd: don\'t count', () => {
  assert.equal(typeKey('Your weekly fuel savings report #45'), 'your weekly fuel savings report ##')
  assert.equal(typeKey('Re: Fwd: Your weekly fuel savings report #146'), typeKey('Your weekly fuel savings report #45'))
  assert.equal(typeKey('Fuel savings for Oct 30, 2026'), typeKey('Fuel savings for November 6, 2026'))
  assert.equal(typeKey('Fuel savings Mon, Nov 2 at 10:46 AM'), typeKey('Fuel savings Tue, Nov 3 at 9:00 PM'))
  assert.notEqual(typeKey('Your weekly fuel savings report #45'), typeKey('Your weekly toll report #45'))
  // 🔕 keeps its own key, so the mutes already saved still match.
  assert.equal(subjectKey('Fuel savings for Oct 30'), 'fuel savings for oct #')
})

Deno.test('✕ Not money learns a subject only when it has two words of its own besides money and plain words', () => {
  for (const s of ['Your weekly fuel savings report #45', 'Save 15% on truck insurance this month',
    'Get paid faster with Mudflap fuel card', 'Invoice 1234 from ABC Trucking']) {
    assert.equal(learnedType(s), typeKey(s), s)
  }
  // Real money looks like these, from anyone: learning them would hide real invoices.
  for (const s of ['Invoice INV-2231 for Load 4411', 'Remittance advice from eCapital',
    'Final notice: policy #A-4411 past due', 'Invoice 4411', 'Payment received', 'Payment reminder',
    'Download your statement', 'You just received a payment from eCapital!💰🎉', 'Weekly settlement report',
    'Settlement Summary for check date 10/23/2026', 'Your eCapital Account Payment History Report',
    'PAYMENT RECEIVED IN FULL - OK', 'Premium invoice for policy #4411', 'Your Samsara invoice is ready',
    'Action required: Your payment is past due', 'City of Markham, IL Invoice# 73000390002-11052026 Reminder',
    'Invoice file of customer 5216686 generated for the billing period', 'Оплата страховки за октябрь', '']) {
    assert.equal(learnedType(s), null, s)
  }
  assert.equal(describeSender(TYPE_PREFIX + 'your weekly fuel savings report ##'),
    'emails like "your weekly fuel savings report ##"')
  assert.equal(describeSender('nicusa.com'), 'nicusa.com')
  // A learned type never reads as a sender.
  assert.equal(senderStatus({ [TYPE_PREFIX + 'x y']: 'denied' }, 'ap@xy.com'), undefined)
})

Deno.test('decide: a learned type sends money like it to the daily list, from anyone; never 🔴, 👑 or allowed', () => {
  const email = (subject: string, body: string, sender: string) => {
    const e = readEmail(message())
    e.subject = subject
    e.text = body
    e.from = parseAddress(sender)
    e.attachments = []
    return e
  }
  const fuel = 'Your fuel card statement is ready. Payment is due Nov 10.'
  const people = [{ entry: 'anna@truckinsure.com', name: 'Anna Lee', note: '' }]
  // You tapped ✕ Not money on "Your weekly fuel savings report #45" from fleetone.com.
  const tapped = email('Your weekly fuel savings report #45', fuel, 'reports@fleetone.com')
  const senders: Record<string, string> = {
    'ecapital.com': 'allowed',
    [senderEntry(tapped.from.email)]: 'denied',
    [TYPE_PREFIX + learnedType(tapped.subject)!]: 'denied',
  }
  const go = (e: ReturnType<typeof email>, rules: string[] = []) => decide(e, people, rules, senders)

  assert.equal(go(email('Your weekly fuel savings report #46', fuel, 'reports@fleetone.com')).send, 'list')
  // The same type from another company goes to the daily list too, without asking.
  const other = go(email('Fwd: Your weekly fuel savings report #12', fuel, 'noreply@wexinc.com'))
  assert.deepEqual([other.send, other.learned, other.asking], ['list', 'your weekly fuel savings report ##', true])
  // Never: allowed senders, your people, 🔴 urgent insurance, the inbox's own words.
  assert.equal(go(email('Your weekly fuel savings report #46', fuel, 'reports@ecapital.com')).send, 'chat')
  assert.equal(go(email('Your weekly fuel savings report #46', fuel, 'anna@truckinsure.com')).send, 'chat')
  assert.equal(go(email('Your weekly fuel savings report #46', 'Your insurance policy lapsed on Nov 1.',
    'noreply@wexinc.com')).send, 'chat')
  assert.equal(go(email('Your weekly fuel savings report #46', fuel, 'noreply@wexinc.com'), ['fuel']).send, 'ask')
  // Money routing only: without money words it follows the usual rules.
  const plain = go(email('Your weekly fuel savings report #46', 'Great week!', 'noreply@wexinc.com'), ['great week'])
  assert.deepEqual([plain.send, plain.learned], ['chat', ''])
  // Real money from new senders still asks; a load email stays out as always, not because of learning.
  for (const s of ['Invoice INV-2231', 'Remittance advice from eCapital', 'Your weekly toll report #45']) {
    assert.equal(go(email(s, 'Payment of $2,450 is attached.', 'ar@newbroker.com')).send, 'ask', s)
  }
  const load = go(email('Invoice INV-2231 for Load 4411', 'Payment of $2,450.', 'ar@newbroker.com'))
  assert.deepEqual([load.send, load.load, load.learned], ['list', 'Load 4411', ''])
  // A type too common to learn is ignored even if it got on the list some other way.
  senders[TYPE_PREFIX + typeKey('Invoice 4411')] = 'denied'
  senders[TYPE_PREFIX + typeKey('Final notice: policy #A-4411 past due')] = 'denied'
  assert.equal(go(email('Invoice 2231', 'Please pay by Friday.', 'ar@newbroker.com')).send, 'ask')
  assert.equal(go(email('Final notice: policy #A-9000 past due', 'Your premium is late.', 'x@ins.com')).send, 'chat')
})

Deno.test('time: the clock in Bishkek, and moments from it', () => {
  const tz = 'Asia/Bishkek' // UTC+6
  assert.deepEqual(localParts(new Date('2026-11-03T17:30:00Z'), tz), { y: 2026, m: 11, d: 3, h: 23, min: 30 })
  assert.deepEqual(localParts(new Date('2026-11-03T18:05:00Z'), tz), { y: 2026, m: 11, d: 4, h: 0, min: 5 })
  assert.equal(atLocal(tz, 2026, 11, 4, 9).toISOString(), '2026-11-04T03:00:00.000Z')
  assert.equal(atLocal(tz, 2026, 11, 31, 9).toISOString(), '2026-12-01T03:00:00.000Z') // rolls over
  assert.equal(atLocal('America/Chicago', 2026, 7, 1, 9).toISOString(), '2026-07-01T14:00:00.000Z')
})

Deno.test('quiet hours: 22-7 runs past midnight; off and nonsense mean never', () => {
  const tz = 'Asia/Bishkek'
  const at = (h: number) => atLocal(tz, 2026, 11, 3, h, 30)
  const night = parseQuiet('22-7')
  assert.deepEqual(night, { from: 22, to: 7 })
  assert.deepEqual([21, 22, 23, 0, 3, 6, 7, 12].map((h) => isQuiet(at(h), tz, night)),
    [false, true, true, true, true, true, false, false])
  const nap = parseQuiet('13 - 15')
  assert.deepEqual([12, 13, 14, 15].map((h) => isQuiet(at(h), tz, nap)), [false, true, true, false])
  assert.equal(parseQuiet('off'), null)
  assert.equal(parseQuiet('25-7'), null)
  assert.equal(parseQuiet('7-7'), null)
  assert.equal(isQuiet(at(23), tz, null), false)
})

Deno.test('⏰ later: in an hour, tonight at 19:00, tomorrow at 9:00; "tonight" only before 18:00', () => {
  const tz = 'Asia/Bishkek'
  const now = atLocal(tz, 2026, 11, 30, 15, 20)
  assert.equal(laterTime('h', now, tz).getTime() - now.getTime(), 60 * 60_000)
  assert.equal(laterTime('e', now, tz).toISOString(), atLocal(tz, 2026, 11, 30, 19).toISOString())
  assert.equal(laterTime('m', now, tz).toISOString(), atLocal(tz, 2026, 12, 1, 9).toISOString()) // next month
  assert.equal(fmtWhen(laterTime('e', now, tz), now, tz), 'today at 19:00')
  assert.equal(fmtWhen(laterTime('m', now, tz), now, tz), 'tomorrow at 9:00')
  assert.equal(fmtWhen(laterTime('h', now, tz), now, tz), 'today at 16:20')
  const choices = (at: Date) => laterKeyboard(1, 'abc', at, tz).inline_keyboard.map((r) => r[0].callback_data)
  assert.deepEqual(choices(now), ['W:1:abc:h', 'W:1:abc:e', 'W:1:abc:m', 'c:1:abc'])
  assert.deepEqual(choices(atLocal(tz, 2026, 11, 30, 18, 30)), ['W:1:abc:h', 'W:1:abc:m', 'c:1:abc'])
})

Deno.test('tag: emails tagged by hand or by a Gmail filter, one per conversation, the newest', () => {
  const TAG = 'Label_77'
  const records = [
    // Tagging a 3-message conversation in Gmail tags all three.
    { labelsAdded: [
      { message: { id: '18f0a1000000000a', threadId: 't1' }, labelIds: [TAG] },
      { message: { id: '18f0a1000000000c', threadId: 't1' }, labelIds: [TAG] },
      { message: { id: '18f0a1000000000b', threadId: 't1' }, labelIds: [TAG] },
    ] },
    // Starred, not tagged.
    { labelsAdded: [{ message: { id: '18f0a1000000000d', threadId: 't2' }, labelIds: ['STARRED'] }] },
    // Arrived with the tag on (a Gmail filter), and one that arrived without it.
    { messagesAdded: [
      { message: { id: '18f0a1000000000e', threadId: 't3', labelIds: ['INBOX', TAG] } },
      { message: { id: '18f0a1000000000f', threadId: 't4', labelIds: ['INBOX'] } },
    ] },
  ]
  assert.deepEqual(taggedIds(records, TAG), ['18f0a1000000000c', '18f0a1000000000e'])
  assert.deepEqual(taggedIds([], TAG), [])
})

Deno.test('template: the inbox\'s own words come after the templates', () => {
  const e = readEmail(message())
  e.subject = 'Can you call me?'
  e.text = 'Hi Erbol, quick question.'
  e.from = parseAddress('jerry@grtplains.com')
  assert.deepEqual(classify(e, [], ['erbol']), { kind: 'words', label: '🏷 erbol', tags: ['erbol'] })
  assert.equal(classify(e, [], []).kind, 'none')
  assert.equal(personFor(PEOPLE, 'x@mail.aladdincap.com')?.entry, 'aladdincap.com')
  assert.equal(personFor(PEOPLE, 'x@notaladdincap.com'), null)
})

Deno.test('a reply target needs exactly one email link', () => {
  const a = { type: 'text_link', url: 'https://mail.google.com/mail/u/a@x.com/#all/18f0a1' }
  const b = { type: 'text_link', url: 'https://mail.google.com/mail/u/b@x.com/#all/18f0a2' }
  assert.equal(refFromEntities([a, a]) !== null, true)
  assert.equal(refFromEntities([a, b]), null)
  assert.equal(refFromEntities([{ type: 'bold' }]), null)
  assert.equal(refFromEntities(undefined), null)
})

Deno.test('buttons: one row when small, more when open; callback data under 64 bytes', () => {
  const id = '18f0a1b2c3d4e5f6a7b8'
  const data = (kb: { inline_keyboard: { callback_data?: string; text: string }[][] }) =>
    kb.inline_keyboard.flat().map((b) => b.callback_data ?? 'url')
  assert.deepEqual(data(emailKeyboard(7, id, 'u', 'min', 2)),
    ['v:7:' + id, 'R:7:' + id, 'T:7:' + id, 'd:7:' + id, 's:7:' + id])
  assert.deepEqual(data(emailKeyboard(7, id, 'u', 'more', 2)),
    ['c:7:' + id, 'f:7:' + id, 'p:7:' + id, 'url', 'R:7:' + id, 'T:7:' + id, 'a:7:' + id, 'd:7:' + id, 's:7:' + id])
  assert.deepEqual(data(emailKeyboard(7, id, 'u', 'full', 0)),
    ['c:7:' + id, 'url', 'R:7:' + id, 'T:7:' + id, 'a:7:' + id, 'd:7:' + id, 's:7:' + id])
  // A money email from a new sender: ✓ Allow / ✕ Not money on top.
  const ask = emailKeyboard(7, id, 'u', 'min', 0, 'nicusa.com')
  assert.deepEqual(data(ask).slice(0, 2), ['G:7:' + id, 'B:7:' + id])
  assert.equal(ask.inline_keyboard[0][0].text, '✓ Allow nicusa.com')
  const e = readEmail(message({ id }))
  const kbs = [emailKeyboard(99999, id, 'u', 'more', 9, 'x'.repeat(80)), stopKeyboard(99999, e),
    laterKeyboard(99999, id, new Date(), 'Asia/Bishkek')]
  for (const kb of kbs) {
    for (const d of data(kb)) assert.ok(new TextEncoder().encode(d).length <= 64, d)
  }
})

Deno.test('🔕 choices: sender, company (not for gmail.com), emails like this', () => {
  const e = readEmail(message())
  assert.deepEqual(stopKeyboard(3, e).inline_keyboard.map((r) => r[0].callback_data),
    ['M:3:' + e.id + ':s', 'M:3:' + e.id + ':d', 'M:3:' + e.id + ':t', 'c:3:' + e.id])
  e.from = parseAddress('Friend <friend@gmail.com>')
  assert.deepEqual(stopKeyboard(3, e).inline_keyboard.map((r) => r[0].callback_data),
    ['M:3:' + e.id + ':s', 'M:3:' + e.id + ':t', 'c:3:' + e.id])
  assert.equal(companyDomain('a@gmail.com'), null)
  assert.equal(companyDomain('a@aladdincap.com'), 'aladdincap.com')
})

Deno.test('🔕 "emails like this" ignores numbers, dates and Re:, and only that sender', () => {
  assert.equal(subjectKey('Re: Your secure link to Claude.ai is here | 2026-10-15 21:27:38'),
    subjectKey('Your secure link to Claude.ai is here | 2026-10-14 10:46:15'))
  assert.notEqual(subjectKey('Settlement Report -- for AAJ COM'), subjectKey('Over Advance Details'))
  const e = readEmail(message())
  e.from = parseAddress('no-reply@mail.anthropic.com')
  e.subject = 'Your secure link to Claude.ai is here | 2026-10-14 10:46:15'
  const entry = muteEntry(e, 't')!
  assert.ok(isMuted([entry], 'no-reply@mail.anthropic.com', 'Your secure link to Claude.ai is here | 2026-10-29 08:00:00'))
  assert.ok(!isMuted([entry], 'no-reply@mail.anthropic.com', '$100 USD in API credits was added'))
  assert.ok(!isMuted([entry], 'other@mail.anthropic.com', 'Your secure link to Claude.ai is here | 2026-10-29 08:00:00'))
  assert.equal(muteEntry(e, 's'), 'no-reply@mail.anthropic.com')
  assert.equal(muteEntry(e, 'd'), 'mail.anthropic.com')
  assert.equal(describeMute('aladdincap.com'), 'everyone at aladdincap.com')
  // A subject with " :: " in it still works, and so does a sender without an @.
  e.from = parseAddress('reports@factor.com')
  e.subject = 'Weekly :: report 12'
  const odd = muteEntry(e, 't')!
  assert.ok(isMuted([odd], 'reports@factor.com', 'Weekly :: report 13'))
  assert.equal(describeMute(odd), 'emails like "weekly :: report #" from reports@factor.com')
  assert.ok(isMuted(['undisclosed-recipients'], 'undisclosed-recipients'))
  e.from = parseAddress('')
  assert.equal(muteEntry(e, 's'), null)
  assert.equal(companyDomain('x@sbcglobal.net'), null)
  assert.equal(describeMute(entry), 'emails like "your secure link to claude.ai is here | #-#-# #:#:#" from no-reply@mail.anthropic.com')
})

Deno.test('reply threads correctly; reply-all drops yourself and duplicates', () => {
  const e = readEmail(message())
  const decode = (raw: string) => new TextDecoder().decode(base64urlToBytes(raw))

  const one = buildReply(e, 'info@jolgo.app', 'Thanks, received ✅', false)
  assert.deepEqual(one.to, ['heatherg@aladdincap.com'])
  assert.deepEqual(one.cc, [])
  const raw = decode(one.raw)
  const [head, body] = raw.split('\r\n\r\n')
  assert.ok(head.includes('From: info@jolgo.app\r\nTo: heatherg@aladdincap.com\r\n'), head)
  assert.ok(head.includes('Subject: Re: FactorGenie System & TMS Integration <MC#1355817>'), head)
  assert.ok(head.includes('In-Reply-To: <abc@mail.aladdincap.com>'), head)
  assert.ok(head.includes('References: <root@mail.aladdincap.com> <abc@mail.aladdincap.com>'), head)
  assert.equal(new TextDecoder().decode(base64urlToBytes(body.replace(/\r\n/g, ''))), 'Thanks, received ✅')

  const all = buildReply(e, 'info@jolgo.app', 'ok', true)
  assert.deepEqual(all.cc, ['blambert@aladdincap.com', 'jay@aladdincap.com'])

  e.subject = 'Re: Счёт за октябрь'
  e.replyTo = 'billing@aladdincap.com'
  const ru = decode(buildReply(e, 'info@jolgo.app', 'ok', false).raw)
  assert.ok(ru.includes('To: billing@aladdincap.com\r\n'), ru)
  const subject = ru.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)![1]
  assert.equal(new TextDecoder().decode(base64urlToBytes(subject)), 'Re: Счёт за октябрь')
})

Deno.test('words: start of a word, any case, ё = е, whole words when asked', () => {
  assert.equal(findWord('Hi Erbol, see attached', 'erbol*'), 'erbol')
  assert.equal(findWord('Payments are due', 'payment*'), 'payments')
  assert.equal(findWord('Продление страхования', 'страхов*'), 'страхования')
  assert.equal(findWord('Счёт №45 за октябрь', 'счет'), 'счет')
  assert.equal(findWord('Late  payment notice', 'late payment*'), 'late  payment')
  assert.equal(findWord('Please display this', 'pay*'), '')
  assert.equal(findWord('Achieve more', 'ach'), '')
  assert.equal(findWord('anything', '  '), '')
})

Deno.test('rules: commas mean any rule, + means all words', () => {
  assert.deepEqual(parseRules('Payment, Erbol; insurance + payment ,  late   payment\nerbol'),
    ['payment', 'erbol', 'insurance + payment', 'late payment'])
  assert.deepEqual(parseRules(' , ; '), [])
})

Deno.test('similar words come with the family', () => {
  assert.ok(similarWords('payment').includes('invoice'))
  assert.ok(similarWords('оплата').includes('payment'))
  assert.ok(similarWords('insurance').includes('страхов'))
  assert.deepEqual(similarWords('erbol'), [])
})

// The owner's real case: "payment + insurance, erbol" on a trucking inbox.
const RULES = ['payment + insurance', 'erbol']
const cases: [string, string, string, string[], string | null][] = [
  // [subject, body, sender, attachments, expected tag or null = held back]
  ['Premium invoice for policy #4411', 'Please see attached.', 'billing@progressive.com', [], 'invoice + premium'],
  ['Insurance payment received', 'Thanks!', 'ar@aladdincap.com', [], 'payment + insurance'],
  ['Оплата страховки за октябрь', 'Счёт во вложении', 'buh@company.kg', [], 'оплата + страховки'],
  ['COI and invoice', 'Attached for load 4411', 'broker@loads.com', [], 'invoice + coi'],
  ['Docs', 'see attached', 'jerry@grtplains.com', ['Insurance_Invoice_4411.pdf'], 'invoice + insurance'],
  ['Can you call me?', 'Hi Erbol, quick question about the load.', 'heatherg@aladdincap.com', [], 'erbol'],
  ['Lunch tomorrow?', 'Are you free at 1?', 'friend@gmail.com', [], null],
  ['Your receipt from Anthropic', 'Receipt #2117. Read our privacy policy.', 'invoice@mail.anthropic.com', [], null],
  ['Claim your $100 off', 'Cloudflare Connect is almost sold out.', 'em@em1.cloudflare.com', [], null],
  ['Insurance renewal reminder', 'Your policy renews on Nov 1.', 'agent@insure.com', [], null],
]

for (const [subject, body, sender, files, expected] of cases) {
  Deno.test(`"${subject}" ${expected ? 'comes through as ' + expected : 'is held back'}`, () => {
    const e = readEmail(message())
    e.subject = subject
    e.text = body
    e.from = parseAddress(sender)
    e.attachments = files.map((name) => ({ name, mimeType: 'application/pdf', size: 1 }))
    const r = matchRules(e, RULES)
    assert.equal(r.pass, expected !== null, JSON.stringify(r))
    if (expected) assert.ok(r.tags.includes(expected), JSON.stringify(r))
  })
}

Deno.test('only the subject, sender, files and first lines count; no rules means everything; snippet for lists', () => {
  const e = readEmail(message())
  e.subject = 'Update'
  e.attachments = []
  e.text = 'Erbol, payment due Friday.\n\n' + 'x '.repeat(3000)
  assert.ok(matchRules(e, ['erbol']).pass)
  e.text = 'x '.repeat(3000) + 'Erbol, payment due Friday'
  assert.equal(matchRules(e, ['erbol']).pass, false)
  e.text = 'ok\n\nOn Mon, Oct 26, 2026 at 10:00 AM Jerry wrote:\n> erbol said hi'
  assert.ok(matchRules(e, ['erbol']).pass)
  assert.deepEqual(matchRules(e, []), { pass: true, tags: [] })
  assert.equal(matchRules(e, ['tax']).pass, false)
  e.text = ''
  e.snippet = 'Erbol, the truck MC 1355817 is ready'
  assert.deepEqual(matchRules(e, ['1355817', 'erbol']).tags, ['1355817', 'erbol'])
  e.snippet = 'Taxi receipt for Tuesday'
  assert.equal(matchRules(e, ['tax']).pass, false)
})


// ------------------------------------------------------------- deadlines --

const TZ = 'Asia/Bishkek'
// Tue 3 Nov 2026, 12:00 in Bishkek.
const NOW = new Date(Date.UTC(2026, 10, 3, 6, 0))
const plain = (subject: string, text: string) =>
  readEmail(message({
    payload: {
      mimeType: 'text/plain',
      headers: [{ name: 'From', value: 'billing@truckinsure.com' }, { name: 'Subject', value: subject }],
      body: { data: b64(text) },
    },
  }))
const day = (subject: string, text = '') => {
  const d = findDeadline(plain(subject, text), NOW, TZ)
  return d && d.y + '-' + d.m + '-' + d.d
}

Deno.test('deadlines: a date right after due, deadline, cancelled, expires, renewal or "by"', () => {
  assert.equal(day('Final notice: policy #A-4411 past due',
    'Your premium of $1,850 was due Oct 30. Coverage will be cancelled on Nov 10 unless payment is received.'),
    '2026-11-10')
  assert.equal(day('Invoice INV-2231', 'Invoice Date: 11/01/2026\nDue Date: 11/30/2026\nAmount: $500'), '2026-11-30')
  assert.equal(day('W-9', 'Please send the signed W-9 by 11/7. Thank you'), '2026-11-7')
  assert.equal(day('Renewal', 'Your policy renewal date is December 1st, 2026.'), '2026-12-1')
  assert.equal(day('Payment due 2026-11-20'), '2026-11-20')
  assert.equal(day('Deadline: 15 November'), '2026-11-15')
  assert.equal(day('Notice', 'The amount is due on or before Nov. 15, 2026.'), '2026-11-15')
  assert.equal(day('Your COI expires 12/31/26'), '2026-12-31')
  // Today counts; a month that already passed means next year.
  assert.equal(day('Payment due Nov 3'), '2026-11-3')
  assert.equal(day('Payment due Jan 5'), '2027-1-5')
  // Several: the soonest.
  assert.equal(day('Plan', 'First installment due 12/15, second due 11/15'), '2026-11-15')
})

Deno.test('deadlines: no date without a due word, past dates, "due to", nonsense and far-off dates', () => {
  assert.equal(day('Closed', 'Due to the holiday, the office is closed on Nov 11.'), null)
  assert.equal(day('Delivered', 'Delivered on 11/02, invoice attached'), null)
  assert.equal(day('Reminder', 'Your premium was due Oct 30.'), null)
  assert.equal(day('Support', 'Our line expires never, 24/7 support'), null)
  assert.equal(day('Policy', 'This policy expires 11/10/2029.'), null)
  assert.equal(day('Pay by Feb 30'), null)
  // A due word in one sentence doesn't reach a date in another.
  assert.equal(day('Statement', 'Nothing is due. We spoke on Nov 20 about it.'), null)
})

Deno.test('deadline reminders: 3 days before and on the day at 9:00, only those still ahead', () => {
  const iso = (ts: Date[]) => ts.map((t) => t.toISOString())
  assert.deepEqual(iso(deadlineTimes({ y: 2026, m: 11, d: 10 }, NOW, TZ)),
    ['2026-11-07T03:00:00.000Z', '2026-11-10T03:00:00.000Z'])
  assert.deepEqual(iso(deadlineTimes({ y: 2026, m: 11, d: 4 }, NOW, TZ)), ['2026-11-04T03:00:00.000Z'])
  assert.deepEqual(iso(deadlineTimes({ y: 2026, m: 11, d: 3 }, NOW, TZ)), [])
  // Across a month: 3 days before 2 Dec is 29 Nov.
  assert.equal(deadlineTimes({ y: 2026, m: 12, d: 2 }, NOW, TZ)[0].toISOString(), '2026-11-29T03:00:00.000Z')
})

Deno.test('deadline line, calendar link and buttons', () => {
  assert.equal(dueLine({ y: 2026, m: 11, d: 10 }, NOW, TZ), '📅 Due Tue 10 Nov (in 7 days)')
  assert.equal(dueLine({ y: 2026, m: 11, d: 4 }, NOW, TZ), '📅 Due Wed 4 Nov (tomorrow)')
  assert.equal(dueLine({ y: 2026, m: 11, d: 3 }, NOW, TZ), '📅 Due Tue 3 Nov (today)')
  const url = new URL(calendarLink({ y: 2026, m: 12, d: 31 }, 'Policy renewal', 'https://mail.google.com/x'))
  assert.equal(url.origin + url.pathname, 'https://calendar.google.com/calendar/render')
  assert.equal(url.searchParams.get('action'), 'TEMPLATE')
  assert.equal(url.searchParams.get('dates'), '20261231/20270101')
  assert.equal(url.searchParams.get('text'), 'Due: Policy renewal')
  assert.equal(url.searchParams.get('details'), 'https://mail.google.com/x')

  const id = '18f0a1b2c3d4e5f6a7b8'
  const kb = emailKeyboard(7, id, 'u', 'min', 0, '', { url: 'https://cal', done: false })
  assert.deepEqual(kb.inline_keyboard.map((r) => r.map((b) => b.callback_data ?? b.url)), [
    ['https://cal', 'Z:7:' + id],
    ['v:7:' + id, 'R:7:' + id, 'T:7:' + id, 'd:7:' + id, 's:7:' + id],
  ])
  assert.deepEqual(kb.inline_keyboard[0].map((b) => b.text), ['📅 Add to Calendar', '✕ Wrong date'])
  const done = emailKeyboard(7, id, 'u', 'more', 0, '', { url: 'https://cal', done: true })
  assert.deepEqual(done.inline_keyboard[1].map((b) => b.text), ['📅 Add to Calendar', '✓ Done'])

  const e = plain('Renewal', 'Hello')
  const t = cardText({ label: '💰 Insurance payment', email: e, inbox: { email: 'a@b.com', name: '' }, link: 'L',
    timeZone: TZ, body: 'Hello', due: '📅 Due Tue 10 Nov (in 7 days)' })
  assert.deepEqual(t.split('\n').slice(3),
    ['<a href="L">📝</a> <code>Renewal</code>', '📅 Due Tue 10 Nov (in 7 days)', '', 'Hello', '', '🕐 26 Oct, 14:32'])
})

// ------------------------------------------------------- nobody answered --

Deno.test('working hours: 8:00-20:00 in Bishkek, every day; nights are skipped', () => {
  const at = (d: number, h: number, min = 0) => atLocal(TZ, 2026, 11, d, h, min)
  const plus4 = (t: Date) => addWorkingHours(t, 4, TZ).toISOString()
  assert.equal(plus4(at(3, 12)), at(3, 16).toISOString())
  assert.equal(plus4(at(3, 18)), at(4, 10).toISOString()) // 2 hours tonight, 2 tomorrow morning
  assert.equal(plus4(at(3, 23)), at(4, 12).toISOString()) // at night: from 8:00
  assert.equal(plus4(at(4, 5, 30)), at(4, 12).toISOString())
  assert.equal(plus4(at(3, 16)), at(3, 20).toISOString())
  assert.equal(plus4(at(3, 20)), at(4, 12).toISOString())
  assert.equal(plus4(at(7, 9)), at(7, 13).toISOString()) // Saturday counts too
})

Deno.test('no-reply senders get no "nobody answered" check', () => {
  for (const a of ['noreply@x.com', 'no-reply@bank.com', 'do-not-reply@a.io', 'donotreply@b.com',
    'notifications@github.com', 'mailer-daemon@googlemail.com', 'no_reply@x.com']) assert.ok(isNoReply(a), a)
  for (const a of ['anna@truckinsure.com', 'noah@broker.com', 'replies@x.com', 'notary@law.com']) assert.ok(!isNoReply(a), a)
})

Deno.test('answered: a sent message in the conversation after the email', () => {
  const thread = (msgs: [string[], number][]) => ({ messages: msgs.map(([labelIds, t]) => ({ labelIds, internalDate: String(t) })) })
  assert.ok(answeredAfter(thread([[['INBOX'], 100], [['SENT'], 200]]), 100))
  assert.ok(!answeredAfter(thread([[['SENT'], 50], [['INBOX'], 100]]), 100)) // the answer was to an older email
  assert.ok(!answeredAfter(thread([[['INBOX', 'UNREAD'], 100]]), 100))
  assert.ok(!answeredAfter({}, 100))
})

Deno.test('a tagged conversation: new replies come without the tag, but the conversation has it', () => {
  // Like the T-Mobile "Number transfer" chain on 3 Nov: tagged at 15:27, two more replies at 16:32 and 16:34.
  const thread = {
    messages: [
      { labelIds: ['Label_1', 'SENT'] },
      { labelIds: ['Label_1', 'IMPORTANT', 'INBOX'] },
      { labelIds: ['SENT'] },
      { labelIds: ['IMPORTANT', 'INBOX'] },
    ],
  }
  assert.ok(threadHasLabel(thread, 'Label_1'))
  assert.ok(!threadHasLabel(thread, 'Label_9'))
  assert.ok(!threadHasLabel({ messages: [{ labelIds: ['INBOX'] }, {}] }, 'Label_1'))
  assert.ok(!threadHasLabel({}, 'Label_1'))
})

Deno.test('replies to follow: the conversation is tagged or starred, though the new reply carries neither', () => {
  // The T-Mobile chain: tagged at 15:27; Dre's replies at 16:32 and 16:34 came without the tag.
  const tagged = { messages: [{ labelIds: ['Label_1', 'SENT'] }, { labelIds: ['Label_1', 'INBOX'] }, { labelIds: ['INBOX'] }] }
  assert.deepEqual(conversationOf(tagged, 'Label_1'), { tagged: true, starred: false })
  // Starring a conversation in Gmail stars one email in it.
  const starred = { messages: [{ labelIds: ['INBOX', 'STARRED'] }, { labelIds: ['SENT'] }, { labelIds: ['INBOX', 'UNREAD'] }] }
  assert.deepEqual(conversationOf(starred, 'Label_1'), { tagged: false, starred: true })
  assert.deepEqual(conversationOf(starred, null), { tagged: false, starred: true })
  // Just a conversation you wrote in: not followed.
  const plain = { messages: [{ labelIds: ['SENT'] }, { labelIds: ['INBOX'] }] }
  assert.deepEqual(conversationOf(plain, 'Label_1'), { tagged: false, starred: false })
  assert.deepEqual(conversationOf({}, 'Label_1'), { tagged: false, starred: false })
})

Deno.test('Gmail hiccups are tried again; real refusals are not', () => {
  const precondition = '{"error":{"code":400,"message":"Precondition check failed.","errors":[{"reason":"failedPrecondition"}]}}'
  assert.ok(isGmailHiccup(400, precondition)) // the 5 Nov one-minute blip on the personal Gmail inbox
  assert.ok(isGmailHiccup(500, 'backend error'))
  assert.ok(isGmailHiccup(503, ''))
  assert.ok(isGmailHiccup(429, 'rate limit'))
  assert.ok(!isGmailHiccup(400, '{"error":{"message":"Invalid label"}}'))
  assert.ok(!isGmailHiccup(401, 'invalid credentials'))
  assert.ok(!isGmailHiccup(403, 'insufficient permissions'))
  assert.ok(!isGmailHiccup(404, 'not found'))
})

Deno.test('inbox alerts: only after 10 minutes of failures, once', () => {
  const now = new Date(Date.UTC(2026, 10, 5, 18, 41))
  const ago = (min: number) => new Date(now.getTime() - min * 60_000)
  assert.equal(inboxAlert(null, null, now), false) // working
  assert.equal(inboxAlert(now, null, now), false) // the first failed minute: a blip, say nothing
  assert.equal(inboxAlert(ago(9), null, now), false)
  assert.equal(inboxAlert(ago(10), null, now), true)
  assert.equal(inboxAlert(ago(30), ago(20), now), false) // told once already
  assert.equal(alertText('a<b>@x.com', 12),
    '⚠️ I can\'t reach Gmail for <b>a&lt;b&gt;@x.com</b> (12 minutes now). I keep trying every minute. ' +
    'No email is lost: they come here as soon as it works again. /status shows it.')
  assert.match(recoveredText('info@samexpress.com'), /^✅ Gmail works again for <b>info@samexpress\.com<\/b>/)
})

// ------------------------------------------------------- the message itself --

Deno.test('the message itself: signature, phone block and legal footer cut; contacts kept apart', () => {
  // Rebecca's real reply (3 Nov): her name, title and phones under the text, then eCapital's legal footer.
  // Outlook puts zero-width marks after the name and non-breaking dashes in the phone numbers.
  const rebecca = 'I have forwarded this to the Credit/Portfolio team for review.\n\nRebecca Downard​​​​\n' +
    'Senior Account Manager\nTransportation Division\no  705‑418‑2752  |\nt  800‑705‑1500 ext. 4504  |\n' +
    'e  Rebecca.Downard@ecapital.com\n\nThis email and any files transmitted with it are confidential, and are ' +
    'intended solely for the use of the individual or entity to whom this email is addressed. If you are not one of ' +
    'the named recipient(s) please notify the sender and delete this message immediately. Any other use is strictly prohibited.'
  assert.deepEqual(splitSignature(rebecca, 'Rebecca Downard', 'rebecca.downard@ecapital.com'), {
    main: 'I have forwarded this to the Credit/Portfolio team for review.',
    contacts: ['Senior Account Manager', 'Transportation Division', 'o 705‑418‑2752', 't 800‑705‑1500 ext. 4504'],
  })
  // A sign-off.
  assert.deepEqual(splitSignature('Can you send the POD for load 4411 today?\n\nThanks,\nJohn Smith\n' +
    'Dispatch | Swift Freight\n(555) 123-4567', 'John Smith', 'john@swift.com'), {
    main: 'Can you send the POD for load 4411 today?',
    contacts: ['Dispatch | Swift Freight', '(555) 123-4567'],
  })
  // No sign-off and another name: the short lines at the end with an address or a phone.
  assert.deepEqual(splitSignature('Please send the BOL today, the receiver is waiting.\n\nMike T\nSafety Dept\n' +
    'mike@acme.com | 555-123-4567'), {
    main: 'Please send the BOL today, the receiver is waiting.',
    contacts: ['Mike T', 'Safety Dept', 'mike@acme.com | 555-123-4567'],
  })
  // Nothing to cut; a "Thanks!" that opens the email is the message; a legal footer alone still goes.
  assert.deepEqual(splitSignature('Load picked up, driver on the way.'), { main: 'Load picked up, driver on the way.', contacts: [] })
  assert.equal(splitSignature('Thanks!\n\nGot the check today, all good.').main, 'Thanks!\n\nGot the check today, all good.')
  assert.deepEqual(splitSignature('Please call me.\n\nCONFIDENTIALITY NOTICE: This message is confidential and ' +
    'intended solely for the addressee. If you received it in error, please delete it.'), { main: 'Please call me.', contacts: [] })
  // A phone number in the message itself stays; so does a message made of short lines.
  assert.equal(splitSignature('Call me at 555-123-4567\nThanks').main, 'Call me at 555-123-4567')
  assert.equal(splitSignature('Driver: Ahmed\nTruck 104\nPhone 555-123-4567', 'Dispatch').main,
    'Driver: Ahmed\nTruck 104\nPhone 555-123-4567')
})

const R = 'Rebecca Downard <rebecca.downard@ecapital.com>'
const US = 'RAH TRANS INC <info@rahtrans.com>'
const T0 = Date.UTC(2026, 10, 25, 21, 58) // 26 Nov, 03:58 in Bishkek
const DAY = 86_400_000
const inThread = (id: string, from: string, labels: string[], at: number, text: string) =>
  readEmail(message({
    id,
    threadId: 'thread-1',
    labelIds: labels,
    internalDate: String(at),
    payload: {
      mimeType: 'text/plain',
      headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'Re: Documents needed for Credit facility increase' }],
      body: { data: b64(text) },
    },
  }))

Deno.test('a reply shows the conversation so far: who said what, oldest first, without greetings and signatures', () => {
  const thread = [
    inThread('m1', R, ['INBOX'], T0, 'Good afternoon,\n\nJust following up on the bank statements.\n\nRebecca Downard\nSenior Account Manager'),
    inThread('m2', US, ['SENT'], T0 + DAY, 'Good afternoon Rebecca,\n\nPlease find attached all bank statements.\n\nBest Regards,\nRAH TRANS INC'),
    inThread('m3', R, ['DRAFT'], T0 + 2 * DAY, 'not sent yet'),
    inThread('m4', R, ['INBOX'], T0 + 3 * DAY, 'I have forwarded this to the Credit/Portfolio team for review.\n\nRebecca Downard'),
    inThread('m5', R, ['INBOX'], T0 + 4 * DAY, 'A later email'),
  ]
  const d = dialogue(thread, thread[3], 'info@rahtrans.com')
  assert.deepEqual(d.turns.map((t) => [t.who, t.you, t.text]), [
    ['Rebecca', false, 'Just following up on the bank statements.'],
    ['You', true, 'Please find attached all bank statements.'],
  ])
  assert.equal(d.older, 0)
  // Only the last 6 are shown; the rest are counted.
  const long = Array.from({ length: 9 }, (_, i) => inThread('x' + i, R, ['INBOX'], T0 + i * DAY, 'Message number ' + i))
  const cut = dialogue(long, long[8], 'info@rahtrans.com')
  assert.deepEqual([cut.turns.length, cut.older, cut.turns[0].text], [6, 2, 'Message number 2'])

  const t = cardText({
    label: '', email: thread[3], inbox: { email: 'info@rahtrans.com', name: 'RAH TRANS INC' }, link: 'L', timeZone: TZ,
    body: 'I have forwarded this to the Credit/Portfolio team for review.', history: d, fold: true,
  })
  assert.ok(t.includes('<blockquote expandable>🗂 <b>Earlier in this conversation</b> (2)\n\n' +
    '👤 <b>Rebecca</b> · 26 Nov, 03:58\nJust following up on the bank statements.\n\n' +
    '🙋 <b>You</b> · 27 Nov, 03:58\nPlease find attached all bank statements.</blockquote>\n' +
    '🆕 <b>Rebecca</b> · 29 Nov, 03:58\nI have forwarded this to the Credit/Portfolio team for review.'), t)
  assert.ok(!t.includes('🕐'), 'the 🆕 line already has the time')
})

Deno.test('long messages fold, and a card never passes Telegram\'s 4096 characters', () => {
  assert.equal(foldText('Short & sweet'), 'Short &amp; sweet')
  const long = 'Word '.repeat(1200)
  const folded = foldText(long)
  assert.ok(folded.includes('\n<blockquote expandable>') && folded.endsWith('(the rest is in Gmail)</blockquote>'), folded.slice(-80))
  // The worst case: a long subject, 6 long turns, a huge message, 6 contact lines, a 📅 line.
  const visible = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  const e = inThread('big', R, ['INBOX'], T0, 'x')
  e.subject = 'S'.repeat(400)
  const turns = Array.from({ length: 6 }, (_, i) => ({ who: 'Rebecca', you: false, when: new Date(T0 + i), text: '&'.repeat(200) }))
  for (const history of [{ turns, older: 3 }, null]) {
    const t = cardText({
      label: '🔴 Insurance · URGENT · 🆕 new sender', email: e, inbox: { email: 'info@rahtrans.com', name: 'RAH TRANS INC' },
      link: 'L', timeZone: TZ, body: '<b>'.repeat(3000), contacts: Array(6).fill('9'.repeat(90)), history, fold: true,
      due: '📅 Due Tue 10 Nov (in 7 days)',
    })
    assert.ok(visible(t).length <= 4096, String(visible(t).length))
  }
})

Deno.test('🛡 insurance without money words: from a company you allowed it comes; from anyone else, the daily list', () => {
  // Like the 17 Dec email from the insurance agent: an underwriting question, no money or urgent words.
  // It went to the daily list, though the agency was on the money list.
  const mail = (from: string, subject: string, text: string) =>
    readEmail(message({
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }], body: { data: b64(text) } },
    }))
  const agent = mail('Sam Agent <sam@agencyexample.com>', 'Info need ',
    'Need some info here:\n\nWe have received the inspection report. It indicates that the insured operates a ' +
      "fleet of 80 units, CAB is currently showing 98. Could you please confirm the insured's current fleet size?")
  const allowed = { 'agencyexample.com': 'allowed' }
  const d = decide(agent, [], [], allowed)
  assert.deepEqual([d.kind, d.label, d.send], ['coverage', '🛡 Insurance', 'chat'])
  // Nobody allowed: the daily list, and no ✓ Allow question either.
  assert.deepEqual([decide(agent, [], [], {}).send, decide(agent, [], [], {}).asking], ['list', false])
  // A quote offer from a stranger: "insurance" alone is in every one of them.
  const offer = mail('quotes@coverexample.com', 'Save on commercial truck insurance', 'Get 3 quotes in 5 minutes.')
  assert.equal(decide(offer, [], [], allowed).send, 'list')
  // The inbox's own words still win.
  const own = decide(offer, [], ['quotes'], allowed)
  assert.deepEqual([own.send, own.label], ['chat', '🏷 quotes'])
  // Loads stay out even from an allowed company.
  assert.equal(decide(mail('ops@agencyexample.com', 'Load 4411 cargo insurance certificate', 'Insured amount attached.'),
    [], [], allowed).send, 'list')
  // A VIP is named on it, and comes whatever the money list says.
  const vip = decide(agent, [{ entry: 'sam@agencyexample.com', name: 'Sam Agent', note: '' }], [], {})
  assert.deepEqual([vip.label, vip.send], ['🛡 Insurance · 👑 Sam Agent', 'chat'])
})
