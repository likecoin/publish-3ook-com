import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { inEnglish } from '../app/utils/inddReportEnglish.ts'
import { nameItemPages } from '../app/utils/inddFiles.ts'

const item = (code, message, detail) => ({ level: 'yellow', code, message, ...(detail && { detail }) })

test('inEnglish says the message in English, with its numbers', () => {
  assert.equal(inEnglish(item('left-out-contents', '沒有放入 EPUB：印刷目次，共 31 段 420 字')).message, 'Left out of the EPUB: the printed table of contents, 31 paragraphs, 420 characters')
  assert.equal(inEnglish(item('contents-dropped', '已刪去印刷目次，EPUB 有自己的目錄')).message, 'The printed table of contents is removed with any pictures in it, as the EPUB has its own')
})

test('inEnglish keeps a message that it does not know or that lacks a number', () => {
  assert.equal(inEnglish(item('something-new', '新的提示')).message, '新的提示')
  assert.equal(inEnglish(item('picture-order', '版面推斷')).message, '版面推斷')
})

test('inEnglish says the pages of a detail in English and leaves the words of the book', () => {
  const { detail } = inEnglish(item('format-not-kept', '', '段落底色：PDF 第 3、12 頁\n字體「淚體」（EPUB 用一般字體）：PDF 第 2 頁'))
  assert.equal(detail, 'Shaded paragraphs: PDF page 3, 12\nFont “淚體” (an ordinary font in the EPUB): PDF page 2')
  const said = line => inEnglish(item('x', '', line)).detail
  assert.equal(said('PDF 第 8 頁「他買了 3 張票：去了 2、3 處」'), 'PDF page 8「他買了 3 張票：去了 2、3 處」')
  assert.equal(said('PDF 第 5 頁的目次：第一章：山谷'), 'PDF page 5: 第一章：山谷')
  assert.equal(said('PDF 第 5、6 頁：整頁圖（a.jpg）'), 'PDF page 5, 6: a full-page picture（a.jpg）')
  assert.equal(said('PDF 第 7 頁：3 張'), 'PDF page 7: 3 pictures')
  assert.equal(said('PDF 第 2 頁：AI 服務暫時未能回應，圖片可能沒有放入，請稍後再轉一次'), 'PDF page 2: the AI service did not answer, so pictures here may be missing; please convert the book again later')
  assert.match(said('PDF 第 2、3 頁：同一幅圖，AI 服務暫時未能回應，圖片可能沒有放入，請稍後再轉一次'), /^PDF page 2, 3: the same picture; the AI service did not answer/)
  assert.equal(said('書中的話：PDF 第 3 頁'), '書中的話：PDF 第 3 頁')
  assert.equal(said('頁碼未能確定：山谷'), 'Page not known: 山谷')
  assert.equal(said('頁碼未能確定「山谷」'), 'Page not known「山谷」')
  assert.equal(said('頁碼未能確定標題「山谷」'), 'Page not known (title): 「山谷」')
  assert.equal(said('頁碼未能確定'), 'Page not known')
  assert.equal(said('段落底色：頁碼未能確定'), 'Shaded paragraphs: Page not known')
  assert.equal(said('〈第二章　鐘聲〉：山—谷'), '〈第二章　鐘聲〉：山—谷')
})

test('inEnglish says both names of a chapter that differ', () => {
  const { message, detail } = inEnglish(item('contents-differs', '印刷目次有 1 個章名和正文不同', 'PDF 第 4 頁「二 沉睡的鐘聲」，正文是「二 睡的鐘聲」'))
  assert.match(message, /^1 chapter names differ/)
  assert.equal(detail, 'PDF page 4「二 沉睡的鐘聲」, in the text「二 睡的鐘聲」')
})

test('inEnglish tells of captions that may be of two pictures', () => {
  const said = n => inEnglish(item('captions-of-two', `有 ${n} 條圖說可能同時說兩張大小相近的圖，請核對圖說屬於一張還是兩張`, 'PDF 第 8 頁「山谷與漁網」'))
  assert.equal(said(1).message, 'Captions that may be of two pictures of about the same size: 1. Please check whether each is of one or both')
  assert.match(said(12).message, /size: 12\./)
  assert.equal(said(1).detail, 'PDF page 8「山谷與漁網」')
})

test('inEnglish tells of text that a shape covers in print', () => {
  const left = inEnglish(item('covered-left-out', '有 3 段文字在印刷時被不透明的色塊完全蓋住，讀者看不見，沒有放入 EPUB，請核對；如需要保留，請自行補回', 'PDF 第 12 頁：舊版的河流資料'))
  assert.match(left.message, /^3 paragraphs are wholly covered.*not in the EPUB/)
  assert.equal(left.detail, 'PDF page 12: 舊版的河流資料')
  assert.match(inEnglish(item('covered-unsure', '有 1 段文字可能被色塊蓋住，未能確定印刷時是否看得見，仍保留在 EPUB，請核對')).message, /^1 paragraphs may be covered.*kept in the EPUB/)
})

test('inEnglish tells of boxes before a title, and of subtitles', () => {
  const moved = inEnglish(item('box-moved', '有 2 處文字框印在章名之前，已移到所屬的章名之後，框內文字和次序不變', 'PDF 第 12 頁「第一章　山谷」'))
  assert.match(moved.message, /^Text boxes in 2 places.*moved after it/)
  assert.equal(moved.detail, 'PDF page 12「第一章　山谷」')
  assert.match(inEnglish(item('box-unsure', '有 1 處文字框印在章名之前，未能確定屬於哪一章，沒有移動，請核對')).message, /in 1 places.*not moved/)
  assert.match(inEnglish(item('subtitles-joined', '有 3 個標題的正題和副題樣式不同，已合成一個標題。如果是兩個標題，請回到標題的步驟分開')).message, /^3 titles have a main title and a subtitle/)
})

test('inEnglish tells of marks of notes that stand alone, and of captions without a picture', () => {
  const { message, detail } = inEnglish(item('note-mark-alone', '正文有 3 個註號找不到註釋，已照原樣保留，沒有連結，請核對', 'PDF 第 1 頁：➋，「細雨落在屋簷」之後\nPDF 第 4 頁：➌、➍，「山谷、河流，之後」之後'))
  assert.match(message, /^3 marks of notes.*without links/)
  assert.deepEqual(detail.split('\n'), ['PDF page 1: ➋, after 「細雨落在屋簷」', 'PDF page 4: ➌, ➍, after 「山谷、河流，之後」'])
  const caption = inEnglish(item('caption-unbound', '有 2 條圖說找不到所屬的圖，已留在正文，請核對圖和圖說的位置', 'PDF 第 8 頁「圖 3 山谷」'))
  assert.match(caption.message, /^2 captions have no picture/)
  assert.equal(caption.detail, 'PDF page 8「圖 3 山谷」')
})

test('inEnglish tells of sentences in two where the PDF has no text to go by', () => {
  const { message, detail } = inEnglish(item('sentence-unjoined', '有 2 處句子可能分成了兩段，PDF 的文字是圖形，未能確定，已照 INDD 保留，請核對', '「第一章 山谷」：「⋯⋯故事的主角出現」／「在村口的木橋旁邊。」\n章名未能確定：「⋯⋯燈火」／「亮了。」'))
  assert.match(message, /^Sentences may be split.* in 2 places/)
  assert.deepEqual(detail.split('\n'), ['「第一章 山谷」：「⋯⋯故事的主角出現」／「在村口的木橋旁邊。」', 'Chapter not known: 「⋯⋯燈火」／「亮了。」'])
  assert.match(inEnglish(item('sentences-joined-unseen', '有 5 處句子分成兩段，前段的結尾不能獨立成句，已接回同一段（PDF 的文字是圖形，未能核對版面）')).message, /in 5 places are joined again/)
})

test('inEnglish tells of text whose ground was left out', () => {
  const { message, detail } = inEnglish(item('text-ground-left', '有 2 處文字印在圖案或框線之上，文字已放入 EPUB，圖案沒有放入，請按頁碼核對', 'PDF 第 9 頁：「山谷的燈火」'))
  assert.match(message, /^Text in 2 places.*the design is not/)
  assert.equal(detail, 'PDF page 9: 「山谷的燈火」')
})

test('inEnglish tells of the texts of a jacket left out', () => {
  const { message, detail } = inEnglish(item('jacket-left-out', '書衣有 2 段文字，內頁沒有，也沒有放入 EPUB。如有作者簡介或內容簡介，請決定要不要補回', 'INDD 第 5 頁：「山谷的鐘聲，共 3 字⋯⋯」，共 120 字\nINDD 第 2#6 頁（書衣稱為「作者簡介」）：「漁人」，共 8 字'))
  assert.match(message, /: 2\. If any is about the author/)
  assert.deepEqual(detail.split('\n'), ['INDD page 5: 「山谷的鐘聲，共 3 字⋯⋯」, 120 characters', 'INDD page 2#6 (called 「作者簡介」 on the jacket): 「漁人」, 8 characters'])
})

test('inEnglish tells when two versions could not be matched', () => {
  const said = rest => inEnglish(item('versions-differ', `INDD 有 387 頁，PDF 有 400 頁。${rest}`)).message
  assert.match(said('未能重新對位，圖片和獨立文字的位置可能不準'), /387 pages and the PDF has 400.*wrong places/)
  assert.match(said('已按各章的文字重新對位'), /matched again by the text/)
  const spreads = rest => inEnglish(item('versions-differ', `INDD 有 287 頁，PDF 有 285 頁（PDF 檔有 144 頁，跨頁當作兩頁計算），兩份檔案可能不是同一版。${rest}`)).message
  for (const rest of ['已按各章的文字重新對位', '未能重新對位']) {
    assert.match(spreads(rest), /^The INDD has 287 pages and the PDF has 285 \(144 in the file, with each spread counted as two\), so/)
  }
})

test('inEnglish says that AI may still judge the pictures left out, where the message does', () => {
  const said = rest => inEnglish(item('pictures-skipped', `有 9 個圖片物件沒有放入 EPUB，請按頁碼核對；${rest}`)).message
  assert.match(said('可返回「確認章名」一步按「讓 AI 判斷」補回，或自行補圖'), /^9 picture objects.*go back to “Headings” and press “Let AI judge”/)
  assert.doesNotMatch(said('如需要，請自行補圖'), /go back/)
})

test('inEnglish says what is told of a book in several files', () => {
  const { message, detail } = inEnglish(item('file-end-open', '有 2 份檔案的最後一段沒有句末標點', 'PDF 第 12 頁「晨霧漸散」'))
  assert.match(message, /^The last paragraphs of 2 files/)
  assert.equal(detail, 'PDF page 12「晨霧漸散」')
  assert.equal(inEnglish(item('pictures-skipped', '', 'INDD 第 2#iv 頁：整頁圖（a.jpg）')).detail, 'INDD page 2#iv: a full-page picture（a.jpg）')
  assert.equal(inEnglish(item('pictures-skipped', '', 'INDD 第 2 頁：PDF 沒有這一頁（圖（舊）2.png）\nINDD 第 3 頁：PDF 沒有這一頁（QR 1）')).detail, 'INDD page 2: the PDF does not have this page（圖（舊）2.png）\nINDD page 3: the PDF does not have this page（QR 1）')
  assert.equal(inEnglish(item('pdf-pages-unpaired', '', 'INDD 第 5 頁：圖片（1）')).detail, 'INDD page 5: 圖片（1）')
  assert.match(inEnglish(item('file-pair-differs', '有 1 份 INDD 和所配的 PDF 文字大部分不同')).message, /of 1 INDD files differs/)
})

test('inEnglish says which pictures are kept that AI took for decoration', () => {
  const { message, detail } = inEnglish(item('pictures-overruled', '有 2 張圖片 AI 認為是裝飾或沒有把握，但看來是相片或有圖說，所以仍放入 EPUB', 'PDF 第 60 頁：約佔版面 18%'))
  assert.match(message, /^AI took 2 pictures for decoration/)
  assert.equal(detail, 'PDF page 60: about 18% of the page')
})

test('inEnglish says what differs in the imprint, line by line, and what print does not show', () => {
  const { message, detail } = inEnglish(item('imprint-differs', '版權頁的文字在 INDD 和 PDF 不同', '兩邊不同：INDD「編輯：甲」，PDF「編輯：乙」\n只在 INDD，已保留：「電子版」\n只在 PDF，沒有放入：「承印：丙」'))
  assert.match(message, /line by line$/)
  assert.equal(detail, 'Different: INDD「編輯：甲」, PDF「編輯：乙」\nOnly in the INDD, kept: 「電子版」\nOnly in the PDF, left out: 「承印：丙」')
  assert.equal(inEnglish(item('unpainted-letters', '有 1 段內有沒有填色的字', 'PDF 第 2 頁：作者：甲（沒有放入「者者」）')).detail, 'PDF page 2: 作者：甲 (left out: 「者者」)')
})

test('inEnglish says that a page cannot be judged, and which signs to check', () => {
  const said = detail => inEnglish(item('pictures-unsure', '有 1 幅圖沒有放入，請核對', detail)).detail
  assert.match(said('PDF 第 12 頁：這一頁不能交給 AI 判斷，再轉一次也一樣，圖片可能沒有放入，請對照 PDF 核對'), /^PDF page 12: AI cannot judge this page/)
  assert.match(said('PDF 第 2、3 頁：同一幅圖，這一頁不能交給 AI 判斷，再轉一次也一樣，圖片可能沒有放入，請對照 PDF 核對'), /^PDF page 2, 3: the same picture; AI cannot/)
  const { detail } = inEnglish(item('signs-unsure', '有 4 個符號字型的字元未能在 PDF 確認是符號還是空格，請對照 PDF', 'PDF 第 5 頁：「電話」後面可能欠一個符號 ☎（Wingdings U+00AD）\nPDF 第 6 頁：「地址」前面的符號 ■（Wingdings U+00A0）是按同類符號補上\nPDF 第 7 頁：只有符號的一行可能欠一個符號（Symbol U+00AD）\n註釋：「甲」後面可能欠一個符號（Symbol U+00AD）'))
  assert.deepEqual(detail.split('\n'), [
    'PDF page 5: after 「電話」, a sign may be missing: ☎（Wingdings U+00AD）',
    'PDF page 6: before 「地址」, the sign ■（Wingdings U+00A0） is put in after others like it',
    'PDF page 7: on a line of signs alone, a sign may be missing:（Symbol U+00AD）',
    'Note: after 「甲」, a sign may be missing:（Symbol U+00AD）',
  ])
})

test('inEnglish says why the notes are numbered through the book', () => {
  const { message, detail } = inEnglish(item('notes-counted', '註釋的號碼在全書連續編排，可能和印刷不同，請核對', '未能由 PDF 讀出印刷的註號：PDF 第 3、4 頁\n印刷的註號不是數字，或未能由 PDF 讀出：PDF 第 5 頁\n正文提到註釋的號碼，要按新號碼修改：PDF 第 9 頁'))
  assert.match(message, /^The notes are numbered/)
  assert.equal(detail, 'the printed note numbers could not be read from the PDF: PDF page 3, 4\nthe printed note numbers are not digits, or could not be read from the PDF: PDF page 5\nthe text names a note by its number, which has to be changed to the new one: PDF page 9')
})

test('inEnglish says how a title is aligned', () => {
  assert.equal(inEnglish(item('title-aligns', '有 1 個標題的對齊和同類標題不同', 'PDF 第 9 頁「鐘聲靠右」靠右')).detail, 'PDF page 9「鐘聲靠右」 to the right')
})

test('inEnglish names the typefaces that differ, and what stays of a picture', () => {
  assert.match(inEnglish(item('font-differs', '正文的字體，INDD 是明體（宋體），PDF 是黑體，可能是匯出 PDF 時換了字型；EPUB 照 INDD，請核對')).message, /^The INDD sets the text in Song \(Ming\) and the PDF in Hei \(sans serif\),/)
  assert.equal(inEnglish(item('picture-words-left', '有 2 幅圖沒有放入，圖內文字或圖說留在正文，請核對', 'PDF 第 9 頁：圖內 7 段文字，圖說「甲圖說」\nPDF 第 10 頁：圖說「乙」')).detail, 'PDF page 9: 7 pieces of text in the picture, caption 「甲圖說」\nPDF page 10: caption 「乙」')
})

test('inEnglish tells where the titles of the jacket are from', () => {
  const { message, detail } = inEnglish(item('jacket-added', '已按你的選擇放入書衣文字，共 3 章', '「作者簡介」：標題是加上的\n「書衣文字」：頁上沒有標題，名稱只在目錄\n「說明」：標題照書衣'))
  assert.equal(message, 'The texts of the jacket you chose are in the EPUB, as 3 chapters')
  assert.deepEqual(detail.split('\n'), ['「作者簡介」: a title that was added', '「書衣文字」: only in the table of contents, as the page has no title', '「說明」: the title of the jacket'])
})

test('inEnglish says which letters print lacks, and what may be a running head', () => {
  const missing = inEnglish(item('letters-missing', '有 2 個字在 PDF 印成空白方格（字型沒有這個字），沒有放入 EPUB，請核對原來是甚麼字', 'PDF 第 5 頁：「牧人〔字〕過橋」'))
  assert.match(missing.message, /^2 letters are printed as empty boxes/)
  assert.equal(missing.detail, 'PDF page 5: 「牧人〔字〕過橋」')
  const heads = inEnglish(item('heads-kept', '有 1 組文字在幾頁重複，可能是書眉，也可能是欄目名，已保留在正文，請核對', '「山谷」：PDF 第 5、6 頁'))
  assert.match(heads.message, /^1 pieces of text/)
  assert.equal(heads.detail, '「山谷」: PDF page 5, 6')
  const large = inEnglish(item('heads-large', '有 2 組文字比正文大，在多頁的同一位置重複，已當作書眉，沒有放入 EPUB，請核對；如是欄目名，請自行補回', '「默想」：PDF 第 5、6、8、9 頁'))
  assert.match(large.message, /^2 pieces of text in larger type/)
  assert.equal(large.detail, '「默想」: PDF page 5, 6, 8, 9')
})

test('inEnglish knows every code of the converter', async () => {
  const source = await readFile(new URL('../node_modules/@likecoin/docx-to-epub/dist/idml.js', import.meta.url), 'utf8')
  const table = await readFile(new URL('../app/utils/inddReportEnglish.ts', import.meta.url), 'utf8')
  const codes = [/code: ?"([a-z-]+)"/g, /"(?:green|yellow|red)", "([a-z-]+)"/g].flatMap(pattern => Array.from(source.matchAll(pattern), ([, code]) => code))
  assert.ok(codes.length > 80, 'the converter is written in another way')
  assert.deepEqual([...new Set(codes)].filter(code => !table.includes(`'${code}'`)), [])
})

test('inEnglish leaves no Chinese of the converter in a detail, nor any stuck to a number', () => {
  const said = (code, detail) => inEnglish(item(code, '', detail)).detail
  assert.equal(said('overset-kept', 'PDF 第 5 頁之後：「山谷⋯⋯」（9 字）'), 'PDF page 5 (after it): 「山谷⋯⋯」 (9 characters)')
  assert.equal(said('overset-repeated', 'PDF 第 5 頁之後：「山谷⋯⋯」（9 字），正文在 PDF 第 7、9 頁；正文沒有的字句：「晨」'), 'PDF page 5 (after it): 「山谷⋯⋯」 (9 characters); in the text on PDF page 7, 9; words that the text lacks: 「晨」')
  assert.equal(said('picture-in-text', 'PDF 第 5 頁標題「山〔圖〕谷」'), 'PDF page 5 (title): 「山〔圖〕谷」')
  assert.equal(said('pictures-unsure', 'PDF 第 5 頁：AI 沒有把握'), 'PDF page 5: AI was not sure')
  assert.equal(said('pictures-unsure', 'PDF 第 5、6 頁：同一幅圖，和已放入的圖重疊'), 'PDF page 5, 6: the same picture; over a picture that is in the EPUB')
  assert.equal(said('pdf-only-picture', 'PDF 第 5 頁：圖形或標誌'), 'PDF page 5: a drawing or a logo')
  assert.equal(said('pages-unsure', '相差 -2 頁；3／8'), '-2 pages apart; 3 of 8 texts agree')
  assert.equal(said('conservation-failed', '刪 3 字，增 0 字\n「山谷」'), '3 characters lost, 0 added\n「山谷」')
  assert.equal(said('blank-lines-kept', '「山谷」之前空 2 行'), '「山谷」: 2 blank lines before it')
  assert.equal(said('dashes-unsure', 'PDF 第 5 頁：「山—谷」\n註釋：「橋—」\n〈第二章〉：晨—'), 'PDF page 5: 「山—谷」\nNote: 「橋—」\n〈第二章〉：晨—')
  assert.equal(said('imprint-differs', '⋯⋯另有 4 處'), '⋯⋯and 4 more places')
  const versions = said('versions-differ', 'PDF 第 9 頁之前：INDD 少 2 頁\nINDD 有 3 頁正文在 PDF 沒有對應的頁，EPUB 已保留這些文字\nINDD 第 1#3、1#4 頁在 PDF 沒有，EPUB 已保留這些頁的文字；如是書衣，請自行刪去\n約 12% 的段落在 PDF 的次序不同，EPUB 按 INDD 排列\n各章在兩份檔案相差的頁數不一')
  assert.doesNotMatch(versions, /\p{Script=Han}/u)
  assert.match(versions, /^INDD page 1#3, 1#4: not in the PDF/m)
})

test('inEnglish tells of labels, halves and words that pictures and the text share', () => {
  const said = (code, message, detail) => inEnglish(item(code, message, detail))
  const labels = said('labels-in-text', '有 2 頁的圖上標籤變成了正文，請按頁碼核對', 'PDF 第 5 頁：3 個標籤，圖已放入（山、谷⋯⋯）\nPDF 第 7 頁：1 個標籤，圖沒有放入或不完整（橋（舊））')
  assert.match(labels.message, /^On 2 pages, labels on pictures are in the text/)
  assert.doesNotMatch(labels.message, /Let AI judge/)
  assert.equal(labels.detail, 'PDF page 5: labels: 3; the picture is in the EPUB (山、谷⋯⋯)\nPDF page 7: labels: 1; the picture is missing or not complete (橋（舊）)')
  assert.match(said('labels-in-text', '有 2 頁的圖上標籤變成了正文，可返回「確認章名」一步按「讓 AI 判斷」補回').message, /^On 2 pages.*“Let AI judge”/)
  const halves = said('pictures-halved', '有 2 幅跨頁圖可能只放入一半', 'PDF 第 5 頁：圖的一半沒有放入\nPDF 第 8 頁的圖已放入，PDF 第 9 頁的另一半沒有放入')
  assert.match(halves.message, /^Only one half of 2 pictures/)
  assert.equal(halves.detail, 'PDF page 5: one half of the picture is not in the EPUB\nPDF page 8: the picture is in the EPUB, but not its other half on PDF page 9')
  assert.equal(nameItemPages(halves, { files: [], pages: new Map(), whole: [null, null, null, null, 15, null, null, 18, 19] }).detail, 'PDF page 15: one half of the picture is not in the EPUB\nPDF page 18: the picture is in the EPUB, but not its other half on PDF page 19')
  const both = said('pictures-with-text', '有 1 頁的圖和文字未能分開', 'PDF 第 5 頁：圖和文字未能分開，圖和正文各有一份：「山」、「谷」等 7 段\nPDF 第 6 頁：圖和文字未能分開')
  assert.equal(both.detail, 'PDF page 5: the picture and the text could not be told apart; both have: 「山」、「谷」 and others, 7 paragraphs in all\nPDF page 6: the picture and the text could not be told apart')
})

test('inEnglish says which pages the PDF lacks, and what was made of sentences, notes and pictures', () => {
  const lacks = pages => inEnglish(item('versions-differ', 'INDD 有 9 頁，PDF 有 7 頁', `PDF 少了 INDD 第 ${pages} 頁`))
  assert.equal(lacks('3、12').detail, 'The PDF lacks INDD page 3, 12')
  const named = nameItemPages(lacks('1#3、2#iv'), { files: ['a.indd', 'b.indd'], pages: new Map() }).detail
  assert.ok(named.includes('a.indd') && named.includes('b.indd') && !named.includes('#'), named)
  const said = (code, message, detail) => inEnglish(item(code, message, detail))
  assert.match(said('sentences-parted', '有 2 處句子可能在中間分成了兩段').message, /in 2 places\. This is not certain/)
  assert.match(said('sentences-joined', '有 4 處句子因換頁或排滿一行而分成兩段').message, /in 4 places are joined again$/)
  assert.match(said('picture-lying', '有 1 頁的圖可能是側放的').message, /^1 pages may have pictures lying on their side/)
  const notes = said('typed-notes-drawn', '有 3 個註號在 INDD 是小圖形', 'PDF 第 8 頁：12')
  assert.match(notes.message, /^3 note numbers are small drawings/)
  assert.equal(notes.detail, 'PDF page 8: 12')
})

test('inEnglish tells why a cover inside the book is kept, and what is drawn or left out with it', () => {
  const kept = why => inEnglish(item('inner-cover-kept', `PDF 第 3 頁可能是內頁封面，${why}，已保留整頁的圖，請核對；如不需要，請自行刪去`)).message
  const said = ['沒有封面可以比較', '跟你上載的封面相似，但可能有封面沒有的文字', '跟你上載的封面不同', '未能跟你上載的封面比較'].map(kept)
  for (const [i, why] of [/no cover to compare/, /text that the cover lacks/, /differs from the cover/, /could not be compared/].entries()) {
    assert.match(said[i], /^PDF page 3 may be/)
    assert.match(said[i], why)
  }
  assert.match(inEnglish(item('inner-cover-dropped', 'PDF 第 1 頁是內頁封面，跟你上載的封面是同一設計，沒有重複放入 EPUB')).message, /^PDF page 1 is the cover inside.*not in the EPUB again/)
  const title = more => inEnglish({ ...item('title-pages', `書名頁（PDF 第 3、5 頁）的書名和圖是一個整體，已保留整頁設計${more}`), pages: [3, 5] }).message
  assert.match(title(''), /PDF page 3, 5\).*one design$/)
  assert.match(title('。書名有圖形字，請核對'), /PDF page 3, 5\).*drawn as shapes/)
  const drawn = inEnglish(item('text-drawn', '有 2 頁的文字在 INDD 和 PDF 都是圖形，沒有文字可用，已保留整頁的圖；如要改為文字，請自行輸入', 'PDF 第 5、9 頁'))
  assert.match(drawn.message, /^The text of 2 pages is drawn/)
  assert.equal(drawn.detail, 'PDF page 5, 9')
  assert.match(inEnglish(item('opener-numbers-dropped', '有 40 個章首頁的大數字是版面裝飾，改用文字標題後沒有放入標題，目錄仍有章次')).message, /^The large numbers on 40 chapter/)
})

test('inEnglish tells of title lines that are there twice, and of openings kept as text for their long words', () => {
  assert.match(inEnglish(item('title-line-twice', '書名頁有 2 行文字在 INDD 出現兩次，PDF 只印一次，EPUB 已照 INDD 保留，請核對')).message, /^2 lines of the title page/)
  assert.equal(inEnglish(item('opener-unsure', '有 1 頁章首頁可能是整頁設計，未能確定，已用文字標題，請核對', 'PDF 第 7 頁：圖上的引言較長')).detail, 'PDF page 7: the opening words over the picture are long')
})

test('inEnglish tells of background patterns and of notes left in the text', () => {
  const { message, detail } = inEnglish(item('pattern-left-out', '有 48 字是底紋：字極小或鋪滿整頁，顏色又跟底色很接近，印刷時不是給人閱讀的，沒有放入 EPUB，請按頁碼核對', 'PDF 第 7 頁：48 字'))
  assert.match(message, /^48 characters are a background pattern/)
  assert.equal(detail, 'PDF page 7: 48 characters')
  assert.match(inEnglish(item('pattern-unsure', '有 9 字可能是底紋，未能確定，仍保留在 EPUB，請按頁碼核對；如是底紋，請自行刪去')).message, /^9 characters may be a background pattern/)
  assert.match(inEnglish(item('typed-notes-unlinked', '有 3 段文字像註釋，但未能連到註號，仍在正文，請核對')).message, /^3 paragraphs look like notes/)
})

test('inEnglish tells of pages that AI did not look at', () => {
  const { message, detail } = inEnglish(item('pictures-unasked', '有 2 頁未經 AI 判斷，圖沒有放入 EPUB，請按頁碼核對；如需要，請自行補圖', 'PDF 第 4 頁：圖片\nPDF 第 5 頁：圖形或標誌\nPDF 第 6 頁：細小圖形\nPDF 第 9 頁：標誌'))
  assert.match(message, /^AI did not look at 2 pages/)
  assert.equal(detail, 'PDF page 4: a picture\nPDF page 5: a drawing or a logo\nPDF page 6: a small drawing\nPDF page 9: a logo')
})

test('inEnglish tells of pale pictures and the pages that have only one', () => {
  const pages = inEnglish(item('figure-pages', '有 2 頁只有淡色插圖、沒有正文，已收入整頁', 'PDF 第 4、9 頁'))
  assert.match(pages.message, /^2 pages have only a pale drawing/)
  assert.equal(pages.detail, 'PDF page 4, 9')
  assert.match(inEnglish(item('pictures-pale', '有 3 幅淡色的圖是襯底（在正文後面，或鋪滿沒有正文的頁），沒有放入 EPUB；如需要，請自行補圖')).message, /^3 pale pictures are backgrounds/)
  const pale = inEnglish(item('pictures-pale-chosen', '有 2 幅淡色的圖 AI 認為是圖片，但看來是襯底（在正文後面，或鋪滿沒有正文的頁），沒有放入 EPUB，請按頁碼核對；如需要，請自行補圖', 'PDF 第 4 頁：約佔版面 35%\nPDF 第 9 頁：約佔版面 8%'))
  assert.match(pale.message, /^AI took 2 pale images for pictures/)
  assert.equal(pale.detail, 'PDF page 4: about 35% of the page\nPDF page 9: about 8% of the page')
  const again = inEnglish(item('pictures-repeated', '有 3 個圖案 AI 認為是圖片，但在其他頁的同一位置重複出現，已當作裝飾，沒有放入 EPUB，請按頁碼核對；如需要，請自行補圖', 'PDF 第 7 頁：約佔版面 12%'))
  assert.match(again.message, /^AI took 3 designs for pictures/)
  assert.equal(again.detail, 'PDF page 7: about 12% of the page')
})

test('inEnglish tells of a book without a title page', () => {
  assert.match(inEnglish(item('title-page-unfound', '書內沒有書名頁，如需要請自行加上')).message, /^The book has no title page/)
})
