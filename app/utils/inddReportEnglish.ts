import type { ReportItem } from '@likecoin/docx-to-epub'
import { leftOutInEnglish } from './inddLeftOut.ts'
import { pairLineInEnglish } from './inddPairPages.ts'

// The converter writes its report in Chinese. Each message here is by the item's code, with $1, $2… for
// the numbers of the Chinese one in order.
const MESSAGES: Record<string, string> = {
  'versions-differ': 'The INDD has $1 pages and the PDF has $2, so they may be of different versions. If the INDD was changed for the ebook, you can go on with it; please check the places below. If not, please upload files of the same version. The two were matched again by the text of the chapters. The EPUB takes its text from the INDD and its pictures from the PDF',
  'pdf-pages-paired': '$1 INDD files have another number of pages than their PDFs, and were put together page by page. Please check the pages that were not matched',
  'pdf-pages-unpaired': '$1 INDD files have another number of pages than their PDFs, so their pictures may be out of place. Please check each of these pictures',
  'file-end-open': 'The last paragraphs of $1 files have no closing punctuation, so each may run on into the first paragraph of the next file. The EPUB has not joined them; please check',
  'file-pair-differs': 'Most of the text of $1 INDD files differs from that of their PDFs. Please go back and check the pairs',
  'left-out-master': 'Left out of the EPUB: text of master pages (running heads, page numbers), $1 paragraphs, $2 characters',
  'left-out-hidden': 'Left out of the EPUB: hidden or non-printing text, $1 paragraphs, $2 characters. Please confirm',
  'left-out-pasteboard': 'Left out of the EPUB: text outside the pages, $1 paragraphs, $2 characters. Please confirm',
  'left-out-no-frame': 'Left out of the EPUB: text that is on no page, $1 paragraphs, $2 characters. Please confirm',
  'left-out-not-in-pdf': 'Left out of the EPUB: pages that the PDF does not have (such as the jacket), $1 paragraphs, $2 characters. Please confirm',
  'jacket-added': 'The texts of the jacket you chose are in the EPUB, as $1 chapters',
  'jacket-code-lost': 'The text of the jacket speaks of a QR code, but neither the code nor an address is in the EPUB, so readers cannot look it up. Please add the address or the picture',
  'left-out-running-head': 'Left out of the EPUB: running heads and page numbers, $1 paragraphs, $2 characters',
  'left-out-endnote-story': 'Left out of the EPUB: text other than notes in the endnote frame, $1 paragraphs, $2 characters. Please confirm',
  'left-out-contents': 'Left out of the EPUB: the printed table of contents, $1 paragraphs, $2 characters',
  'left-out-note-number': 'Left out of the EPUB: typed note numbers, $1 paragraphs, $2 characters',
  'left-out-in-picture': 'Left out of the text: words inside pictures, now in the picture descriptions, $1 paragraphs, $2 characters',
  'left-out-title-ornament': 'Left out of the EPUB: ornaments between the parts of a title, $1 paragraphs, $2 characters',
  'page-grounds': 'Pages of $1 parts have a full-page background colour, and are now in boxes with a light background',
  'page-grounds-unsure': 'Some pages have a full-page background colour, but where it begins or ends in the text is not certain, so no box was added. Please check',
  'banners-unsure': 'Some pages have large lettering at the top, but the order of its words, or whether it is a running head, is not certain. It is not in the EPUB. If it is a title, please add it',
  'pictures-with-text': 'The pictures and text on $1 pages could not be told apart, so they are in the EPUB as printed, with their text. The words in the pictures may repeat the text. Please check, and crop or delete them if they are not needed',
  'turned-without-caption': 'Sideways pictures on $1 pages were turned upright, but the INDD has no caption text to use for them (it may be drawn in the picture). Their alternative text has only the title and the picture number. Please add the captions',
  'picture-lying': '$1 pages may have pictures lying on their side, but which way is up is not certain. They are in the EPUB as printed. Please check, and turn them if needed',
  'picture-order': '$1 pages have more than one picture. Their order and the places of their captions were worked out from the layout. Please check',
  'tables-as-text': '$1 tables are given as lines of text without rules. Please check the order',
  'tables-pictured': '$1 tables are pictures taken from the PDF, described by their captions, or by all their text where they have none',
  'table-notes': '$1 notes belong to numbers inside table pictures and cannot be linked. They follow the table with their numbers. Please check',
  'picture-beside-text': 'There may be letters of the text beside them at the edges of $1 pictures, as the PDF has the two in one layer. Please check, and replace them if you have the originals',
  'picture-low-resolution': '$1 pictures have a low resolution and will not be sharp when enlarged. Replace them if you have the originals',
  'judged-low-resolution': '$1 pictures chosen by AI have a low resolution and will not be sharp when enlarged. Replace them if you have the originals',
  'picture-blank': '$1 pictures are blank at their place in the PDF and are not in the EPUB. Please check',
  'blank-lines-dropped': '$1 blank lines beside lists or tables are not in the EPUB. Please check',
  'blank-lines-kept': '$1 blank lines may separate scenes and are kept as in print. To use a sign instead, choose it under the layout options above',
  'contents-dropped': 'The printed table of contents is removed with any pictures in it, as the EPUB has its own',
  'contents-words-dropped': '$1 decorative texts on the contents pages are left out with the printed table of contents',
  'contents-unsure': '$1 pages may be a printed table of contents, but the page numbers do not match the titles of the book. The EPUB keeps this text. Please check',
  'contents-missed': '$1 entries of the printed table of contents have no matching title on their page. Please check the chapter titles',
  'picture-between-text': 'Pictures between paragraphs in $1 places are not in the EPUB. Please check the pages, and add the pictures if needed',
  'drawn-arrows': 'Arrows among the words in $1 places are drawings in the InDesign file. They are written as signs. Please check',
  'picture-in-text': 'Small pictures within the text in $1 places may stand for a character or a sign. They are not in the EPUB. Please check',
  'underline-unsure': '$1 paragraphs have a rather thick underline. It is shown as a plain underline, not as a highlighter. Please check',
  'contents-unmatched': '$1 numbered chapters of the printed table of contents have no title in the EPUB, as their names may have been missed. Please go back to the headings and check',
  'contents-differs': '$1 chapter names differ between the printed table of contents and the text. The EPUB has them as in the text. Please check',
  'chapter-tail': '$1 chapters end in a title or a number alone, which may belong to the next chapter. Please check',
  'imprint-unsure': 'No page is certain to be the imprint, so it is not a chapter of its own. Please check',
  'imprint-chapter': 'The imprint is a chapter of its own and is in the table of contents',
  'imprint-differs': 'The imprint differs between the INDD and the PDF. The EPUB has the text of the INDD, without what only the PDF has. Please decide line by line',
  'imprint-unread': 'The imprint of the PDF has no text that can be read, mostly as it was turned into outlines, so it was not compared with the INDD. The EPUB has the text of the INDD. Please check it against the PDF',
  'imprint-beside': 'The page beside the imprint may be the rest of it, but this is not certain. It stays where it is. Please check',
  'signs-unsure': 'For $1 characters of a symbol font, the PDF did not show whether each is a sign or a space. Please check them against the PDF',
  'unpainted-paragraphs': '$1 paragraphs have no colour at all, and print does not show them. They are not in the EPUB',
  'unpainted-kept': '$1 paragraphs have text without a colour, all through or in a whole table cell. The PDF could not prove whether print shows it, so it is kept in the EPUB. Please check',
  'imprint-moved': 'The imprint, which print has before or within the text, is now at the end of the book',
  'unpainted-letters': '$1 paragraphs have letters without a colour, which print does not show. They are not in the EPUB',
  'covered-left-out': '$1 paragraphs are wholly covered by an opaque shape in print, where readers cannot see them. They are not in the EPUB. Please check, and add them if they are needed',
  'covered-unsure': '$1 paragraphs may be covered by a shape, but whether print shows them is not certain. They are kept in the EPUB. Please check',
  'unpainted-unsure': '$1 paragraphs have letters without a colour. They are not in the EPUB, but the PDF could not prove that print does not show them. Please check',
  'copyright-restored': 'The sign © of $1 paragraphs has no code in the INDD. It is put in by the words around it',
  'title-signs-dropped': 'The ornaments before $1 titles are not in the EPUB',
  'conservation-failed': 'The text of the EPUB does not match the INDD. Please check',
  'note-mismatch': '$1 note numbers do not match their notes. Please check',
  'title-letters-restored': 'Some letters of $1 titles are small drawings in the INDD, and were put back as the printed list of contents has them. Please check',
  'word-pictures': 'Small drawings stand for letters or signs in $1 places in the text. They were cut out of the PDF and put back where they were, but cannot be searched or read aloud. Please change them to text if you know what they are',
  'advert-pages': 'The text and pictures of $1 advertisement pages are one design, so each page was kept whole',
  'publisher-marks': '$1 small pictures on a title page or in the imprint were taken for the logo of the publisher or of a series, and are described so. Please change this if they are not',
  'contents-wording': '$1 entries of the printed table of contents are worded differently from their titles in the text. The contents of the EPUB go by the text. Please check',
  'contents-untitled': '$1 entries of the printed table of contents have no title in the book, so the contents of the EPUB do not have them. Please check',
  'title-aligns': '$1 titles are aligned differently from others of their kind, and each is set as in print. Please check',
  'address-broken': 'Some web addresses are on two lines in print and may not be whole, so they are not links. Please check',
  'colour-voices': '$1 paragraphs are told apart by another colour and may be someone else speaking. The EPUB sets them in another typeface or in bold. Please check',
  'colour-stress': '$1 paragraphs have words that stand out by their colour, which are bold in the EPUB',
  'title-page-unfound': 'The book has no title page. Please add one if it is needed',
  'font-differs': 'The INDD sets the text in $1 and the PDF in $2, perhaps as a font was replaced when the PDF was made. The EPUB follows the INDD. Please check',
  'picture-words-left': '$1 pictures are not in the EPUB, but the words in them or their captions are in the text. Please check',
  'pattern-left-out': '$1 characters are a background pattern: very small, or all over the page, in a colour close to the background, and not meant to be read in print. They are not in the EPUB. Please check by page',
  'pattern-unsure': '$1 characters may be a background pattern. That is not certain, so they are still in the EPUB. Please check by page, and delete them if they are one',
  'contents-order': 'The printed list of contents has $1 entries in another order than the text. The EPUB follows the text. Please check',
  'labels-in-text': 'On $1 pages, labels on pictures are in the text. Please check the pages. Where the picture is in the EPUB as a whole, please delete these words. Where it is missing or not complete, please take the whole picture from the PDF yourself, and then delete them',
  'pictures-halved': 'Only one half of $1 pictures over two pages may be in the EPUB. Please check the pages. If so, please take the whole picture from the PDF yourself, and replace the half in the EPUB with it',
  'labels-pictured': '$1 pictures have labels on them that are text of their own, and were taken from the PDF as one picture with these labels',
  'note-marks-unlinked': '$1 small numbers in the text look like the marks of notes, but which notes they belong to could not be told. They are set small, without links. Please check',
  'note-mark-alone': '$1 marks of notes in the text have no note that could be found. They are kept as they are, without links. Please check',
  'letters-missing': '$1 letters are printed as empty boxes in the PDF, as the font does not have them, and are left out of the EPUB. Please check what they should be',
  'heads-kept': '$1 pieces of text are repeated on two or more pages. They may be running heads or the names of columns, and are kept in the text. Please check',
  'heads-large': '$1 pieces of text in larger type than the text are in the same place on many pages. They were taken for running heads and are not in the EPUB. Please check. If they are the names of columns, please add them back',
  'titles-joined': '$1 titles are printed on two lines set alike, and were joined into one each. If they are two titles, go back to the step of the titles to part them',
  'subtitles-joined': '$1 titles have a main title and a subtitle that are set differently, and were joined into one each. If they are two titles, go back to the step of the titles to part them',
  'box-moved': 'Text boxes in $1 places are printed before the title of their chapter, and were moved after it. Their text and its order are as they were',
  'box-unsure': 'Text boxes in $1 places are printed before the title of a chapter, but which chapter they belong to is not certain. They were not moved. Please check',
  'titles-signed': '$1 lines at the top of a page have the name of a writer under them, and were taken as titles within their chapter that are not in the contents. Please check',
  'titles-inferred': '$1 groups of repeated lines, $2 in all, are set like small titles, and were taken as titles within their chapters. Please check. A group that is no title can be made text all at once',
  'pictures-lapped': 'The photographs on $1 pages overlap, but have captions of their own or text between them, so each is in the EPUB by itself. What is covered in print does not show. Please check, and put in the original pictures if you have them',
  'sections-unsure': '$1 lines are only a number, like the number of a section, but one is missing or it is alone. Please check. Those in a heading style stay headings, and the others stay as text',
  'drawn-dots': 'The small shapes before $1 paragraphs became the signs of a list',
  'notes-counted': 'The notes are numbered through the whole book, which may not be as in print. Please check',
  'note-picture-unsure': '$1 pictures stand beside the notes, and which note they belong to is not certain. They follow the last note of that page. Please check',
  'note-without-text': '$1 note numbers have no note',
  'note-without-reference': '$1 notes have no number in the text',
  'typed-notes-linked': '$1 typed notes are now linked footnotes',
  'typed-notes-drawn': '$1 note numbers are small drawings in the INDD. They were numbered in order and linked. Please check',
  'typed-notes-loose': '$1 typed notes could not be matched to a single number and are at the end of the chapter. Please check',
  'typed-notes-kept': '$1 typed notes could not be matched to a single number and are kept as they are at the end of the chapter. Please check',
  'typed-notes-unlinked': '$1 paragraphs look like notes but could not be linked to a mark. They are still in the text. Please check',
  'typed-notes-after': 'Text follows the notes at the end of a chapter in $1 places. It may or may not belong to the last note, and is kept in the text. Please check',
  'grounds-design': 'The shade on nearly every page is part of the page design and is not in the EPUB',
  'grounds-boxed': '$1 shaded paragraphs are in lightly shaded boxes',
  'grounds-notes': '$1 notes printed outside the shade are moved after the shaded box. Please check',
  'auto-numbers': '$1 paragraphs are numbered by InDesign. The numbers were checked against the PDF; those listed were not found there',
  'opener-pages': '$1 chapter opening pages are kept whole as pictures, as their titles and art are one design. The titles stay in the table of contents and in the picture descriptions. To use text titles instead, choose this under the layout options above',
  'opener-drawn': 'The titles of $1 chapter opening pages are drawn as shapes in the PDF. They were checked against the INDD by their place and length, and the pages are kept whole. Please check that the title in each picture is the one in the table of contents',
  'opener-unsure': '$1 chapter opening pages may be designed as a whole, but this is not certain. They have text titles. Please check',
  'opener-numbers-dropped': 'The large numbers on $1 chapter opening pages are part of the design. With text titles they are left out of the titles, while the table of contents still has the numbers of the chapters',
  'text-drawn': 'The text of $1 pages is drawn as shapes in both the INDD and the PDF, so there is none to use. The pages are kept whole as pictures. To have text instead, please type it in yourself',
  'title-line-twice': '$1 lines of the title page are in the INDD twice, while the PDF prints them once. The EPUB keeps them as the INDD has them. Please check',
  'inner-cover-dropped': 'PDF page $1 is the cover inside the book. It has the same design as the cover you uploaded, so it is not in the EPUB again',
  'title-pages': 'The title page (PDF page $pages) is kept whole as a picture, as its title and art are one design',
  'title-page-lacks': 'The text of the title page lacks the book title, which may be drawn as a shape. Please add it',
  'pdf-only-picture': 'Pictures on $1 pages of the PDF are not in the EPUB. Please check the pages, and add the pictures if needed',
  'pictures-unasked': 'AI did not look at $1 pages. Their pictures are not in the EPUB. Please check the pages, and add the pictures if needed',
  'captions-in-text': '$1 captions set among the text were put under their pictures, by how they are set and where they stand',
  'captions-unsure': '$1 paragraphs are set like captions, but which picture they belong to is not certain. They stay in the text. Please check',
  'caption-unbound': '$1 captions have no picture that could be told to be theirs. They stay in the text. Please check the places of the pictures and the captions',
  // These read as well for one as for many.
  'jacket-left-out': 'Texts of the jacket that are neither on the pages of the book nor in the EPUB: $1. If any is about the author or the book, please decide whether to add it',
  'captions-of-two': 'Captions that may be of two pictures of about the same size: $1. Please check whether each is of one or both',
  'pictures-skipped': '$1 picture objects are not in the EPUB. Please check the pages, and add the pictures if needed',
  'pictures-judged': '$1 pictures are in the EPUB by the judgement of AI. Please check the pictures, their captions and their places',
  'pictures-overruled': 'AI took $1 pictures for decoration or was not sure of them, but they look like photographs or have captions, so they are in the EPUB. Please check, and delete them if they are not needed',
  'pictures-alike': '$1 pictures recur on several pages where AI judged them differently. They are now treated alike. Please check',
  'pictures-outside': '$1 pages before the text or after the imprint are nearly one colour without words, probably endpapers, and are not in the EPUB. Add them if needed',
  'figure-pages': '$1 pages have only a pale drawing and no text, and are in the EPUB as whole pages',
  'pictures-pale': '$1 pale pictures are backgrounds, behind the text or all over a page without text. They are not in the EPUB. If you need them, please add them',
  'pictures-pale-chosen': 'AI took $1 pale images for pictures, but they look like backgrounds, behind the text or all over a page without text. They are not in the EPUB. Please check the pages, and add the pictures if needed',
  'pictures-repeated': 'AI took $1 designs for pictures, but they are in the same place on other pages too, and are treated as decoration. They are not in the EPUB. Please check the pages, and add the pictures if needed',
  'pictures-unsure': '$1 pictures are not in the EPUB. Please check the pages, and add the pictures if needed',
  'repeated-decoration': '$1 designs are in the same place on other pages too, and are treated as decoration, so they are not in the EPUB',
  'pictures-decoration': 'AI took $1 larger designs for decoration. They are not in the EPUB. Please check the pages',
  'decoration-words': 'AI took designs on $1 pages for decoration. They are not in the EPUB but have words in them. Please check, and add them if needed',
  'text-ground-left': 'Text in $1 places is printed over a design or a frame. The text is in the EPUB, and the design is not. Please check the pages',
  'opener-decoration': 'Illustrations on $1 chapter title pages are not in the EPUB, as AI took them for decoration. Please check the pages',
  'small-decoration': 'AI took $1 small designs for decoration. They are not in the EPUB',
  'pdf-differs': 'Most of the text differs between the INDD and the PDF. Please make sure both are of the same book and version',
  'pdf-unproved': 'Text in $1 places was not found in the PDF and could not be checked, mostly as it was turned into outlines for print. The EPUB follows the INDD',
  'pdf-only-text': 'Text in $1 places of the PDF is not in the INDD, nor in the EPUB. Please check',
  'pdf-unnamed': '$1 characters or signs of the PDF have a shape but no code. The EPUB uses the characters of the INDD. Please check the pages listed, if any',
  'pdf-only-lettering': 'Shapes on $1 pages may be words. They are not in the EPUB. Please check',
  'pdf-only-ornament': 'Frames, ornaments or small designs on $1 pages are not in the EPUB',
  'pages-unsure': 'The pages of the INDD and the PDF could not be matched with certainty. Please check the places of chapter titles and separate texts',
  'overset-kept': 'Text in $1 places of the INDD runs past its frame, and is neither in the PDF nor elsewhere in the book: $2 characters in all. The EPUB keeps it so that nothing is lost. Please check each, and delete it if it is an old draft',
  'overset-repeated': 'Text in $1 places of the INDD runs past its frame and repeats text elsewhere in the book. The repeated copy is left out',
  'private-signs': '$1 paragraphs have signs of a special font that the EPUB cannot show. Please replace them with ordinary signs by the PDF',
  'rare-signs': '$1 paragraphs have rare signs that some readers may not show. Please check',
  'unknown-signs': '$1 signs of a symbol font could not be identified and are not in the EPUB. Please add them by the PDF',
  'columns-unsure': '$1 pages have text side by side. The EPUB reads it column by column, which may be wrong. Please check',
  'margin-notes': '$1 texts in the margin have no number and follow the paragraphs of their page. Please check their places',
  'links-on-words': '$1 texts have links whose address cannot be seen in print. The EPUB keeps the links. Please check whether they are needed',
  'idml-unread': 'The INDD has content that is not supported and is not in the EPUB. Please check',
  'label-with-text': '$1 paragraphs part a label from its text by a tab. The EPUB does not break the paragraph there. Please check',
  'sentences-parted': 'Sentences may be split into two paragraphs in $1 places. This is not certain, so they are kept as in the INDD. Please check',
  'sentences-joined': 'Sentences split into two paragraphs by a new page or a full line in $1 places are joined again',
  'sentence-unjoined': 'Sentences may be split into two paragraphs in $1 places. The text of the PDF is drawn as shapes, so this is not certain, and they are kept as in the INDD. Please check',
  'sentences-joined-unseen': 'Sentences split into two paragraphs in $1 places are joined again, as the first part cannot end where it does (the text of the PDF is drawn as shapes, so the layout could not be checked)',
  'lines-unsure': '$1 English paragraphs have a manual break on every line and may be verse. The breaks are kept. Please check',
  'dashes-unsure': '$1 dashes could not be measured in the PDF. They follow others like them in the book, or the INDD. Please check them against the print',
  'lines-blank': '$1 paragraphs have characters in the PDF that cannot be seen on the page. They are not in the EPUB. Please check',
  'lines-blank-kept': '$1 paragraphs have characters in the PDF that cannot be seen on the page. The reason is not certain, so they are kept in the EPUB. Please check',
  'lines-joined': 'Sentences broken by hand at the end of a full line in $1 places are joined again',
  'format-not-kept': 'Some formats of the print are not in the EPUB. No text is missing. Please check the pages for anything that matters to readers',
  'check-opening-quote': 'Please check whether the ‘ before this word is an apostrophe or an opening quotation mark',
  'epubcheck-error': 'The EPUB has errors and cannot be sold',
  'epubcheck-warning': 'The EPUB has warnings. Please confirm',
  'image-unsupported': 'A picture cannot be read',
  'cover-low-resolution': 'The cover has a low resolution: its shorter side is under $1 px',
  'cover-reencoded': 'The cover is now an sRGB JPEG. Please check its colours',
  'cover-unsupported': 'The cover cannot be read. Please use a JPEG or a PNG',
  'cover-missing': 'There is no cover. Please upload a cover image',
}

// What the converter calls the typefaces, in place of the numbers of other messages.
const TYPEFACES: Record<string, string> = { 明體: 'Song (Ming)', 黑體: 'Hei (sans serif)', 楷體: 'Kai', 仿宋: 'Fangsong' }

// Messages of these codes that have certain words in them say something else.
// `$pages` stands for the pages of the PDF that the item is of.
const VARIANTS: Record<string, [words: string, message: string][]> = {
  'versions-differ': [['未能重新對位', 'The INDD has $1 pages and the PDF has $2, so they may be of different versions. If the INDD was changed for the ebook, you can go on with it; please check the places below. If not, please upload files of the same version. The two could not be matched again, so pictures and separate texts may be in the wrong places. The EPUB takes its text from the INDD and its pictures from the PDF']],
  // The names of the step and the button are as the page has them in English.
  'labels-in-text': [['「讓 AI 判斷」', 'On $1 pages, labels on pictures are in the text. Please check the pages. Where the picture is in the EPUB as a whole, please delete these words. Where it is missing or not complete, go back to “Headings” and press “Let AI judge”, or take the whole picture from the PDF yourself, and then delete them']],
  'pictures-skipped': [['「讓 AI 判斷」', '$1 picture objects are not in the EPUB. Please check the pages. To put them in, go back to “Headings” and press “Let AI judge”, or add the pictures yourself']],
  'title-pages': [['書名有圖形字', 'The title page (PDF page $pages) is kept whole as a picture, as its title and art are one design. Letters of the title are drawn as shapes. Please check them']],
  'inner-cover-kept': [
    ['沒有封面可以比較', 'PDF page $1 may be the cover inside the book. There is no cover to compare it with. The whole page is kept as a picture. Please check, and delete it if it is not needed'],
    ['可能有封面沒有的文字', 'PDF page $1 may be the cover inside the book. It is like the cover you uploaded, but may have text that the cover lacks. The whole page is kept as a picture. Please check, and delete it if it is not needed'],
    ['跟你上載的封面不同', 'PDF page $1 may be the cover inside the book. It differs from the cover you uploaded. The whole page is kept as a picture. Please check, and delete it if it is not needed'],
    ['未能跟你上載的封面比較', 'PDF page $1 may be the cover inside the book. It could not be compared with the cover you uploaded. The whole page is kept as a picture. Please check, and delete it if it is not needed'],
  ],
}

// The converter's own words in the details. Each stands alone, before or after a page.
const PHRASES: [RegExp, string][] = [
  [/起始頁/, 'Starting'],
  [/(\d+) 張/, '$1 pictures'],
  [/(\d+) 字/, '$1 characters'],
  [/(\d+) 處/, '$1 places'],
  [/之前：INDD 少 (\d+) 頁/, 'before this, the INDD has $1 pages fewer'],
  [/有底色、框線或上下線的方框/, 'Boxes with a shade, a frame or rules'],
  [/段落底色/, 'Shaded paragraphs'],
  [/段落的上下線或右邊線/, 'Rules above, below or right of paragraphs'],
  [/有顏色的文字（EPUB 一律用深色字）/, 'Coloured text (dark in the EPUB)'],
  [/表格或分欄的文字（欄與欄之間只有空格）/, 'Tables or columns of text (only spaces between columns)'],
  [/標題的顏色（太淺或多於一種，EPUB 用深色字）/, 'Colours of titles (too light, or more than one; dark in the EPUB)'],
  [/整本書正文的顏色（EPUB 一律用深色字），由這頁起/, 'The colour of all the text (dark in the EPUB), from here on'],
  [/字體「([^」]+)」（EPUB 用一般字體）/, 'Font “$1” (an ordinary font in the EPUB)'],
  [/未能在印刷頁確認標題的位置/, 'the title was not found on the printed page'],
  [/縮至手機闊度後，標題太小/, 'the title is too small at the width of a phone'],
  [/同一頁有不同級別的標題/, 'titles of different levels on one page'],
  [/同級的其他章首頁(?:沒有|多數不能保留)整頁設計/, 'most other opening pages of this level cannot be kept as they are designed'],
  [/未能分開頁上的文字和圖/, 'text and art could not be told apart'],
  [/PDF 沒有這一頁/, 'the PDF does not have this page'],
  [/跨頁圖，未能拼合/, 'a picture over two pages that could not be joined'],
  [/整頁圖/, 'a full-page picture'],
  [/圖上有文字/, 'text over the picture'],
  [/圖上的引言較長/, 'the opening words over the picture are long'],
  [/幾幅圖重疊/, 'pictures over one another'],
  [/多頁重複的圖案/, 'a design repeated on many pages'],
  [/細小圖案/, 'a small design'],
  [/AI 沒有把握/, 'AI was not sure'],
  [/同頁的字是圖形，EPUB 沒有收入，所以這個也沒有放入/, 'the words of this page are drawn as shapes and are not in the EPUB, so this is not either'],
  [/表格，未能從 PDF 擷取，文字保留在正文/, 'a table that could not be taken from the PDF; its words stay in the text'],
  [/和已放入的圖重疊/, 'over a picture that is in the EPUB'],
  [/跨頁圖，PDF 分在兩頁/, 'a picture over two pages, which the PDF has apart'],
  [/INDD 沒有這一頁/, 'the INDD does not have this page'],
  [/圖和文字未能分開/, 'the picture and the text could not be told apart'],
  [/在 PDF 的位置是空白/, 'blank at its place in the PDF'],
  [/整頁單色/, 'the whole page is of one colour'],
  [/圖片/, 'a picture'],
  [/圖形或標誌/, 'a drawing or a logo'],
  [/細小圖形/, 'a small drawing'],
  [/標誌/, 'a logo'],
  [/章名頁/, 'a chapter title page'],
  [/標題旁邊有每頁相同的大字，沒有放入/, 'large words beside the title are the same on every page, and are left out'],
  [/約佔版面 (\d+)%/, 'about $1% of the page'],
  [/全部當作圖片/, 'all taken as pictures'],
  [/全部當作裝飾/, 'all taken as decoration'],
  [/印刷的註號不是數字，或未能由 PDF 讀出/, 'the printed note numbers are not digits, or could not be read from the PDF'],
  [/未能由 PDF 讀出印刷的註號/, 'the printed note numbers could not be read from the PDF'],
  [/印刷的註號在一章之內重新開始或不順序/, 'the printed note numbers start again within a chapter, or are out of order'],
  [/正文提到註釋的號碼，要按新號碼修改/, 'the text names a note by its number, which has to be changed to the new one'],
  [/可能是版權頁/, 'may be the imprint'],
  [/AI 服務暫時未能回應，圖片可能沒有放入，請稍後再轉一次/, 'the AI service did not answer, so pictures here may be missing; please convert the book again later'],
  [/這一頁不能交給 AI 判斷，再轉一次也一樣，圖片可能沒有放入，請對照 PDF 核對/, 'AI cannot judge this page, and converting again will not help, so pictures here may be missing; please check it against the PDF'],
].map(([pattern, english]) => [new RegExp(`^${(pattern as RegExp).source}$`), english as string])

const SAME_PICTURE = '同一幅圖，'
const phrase = (text: string): string | undefined => {
  if (text.startsWith(SAME_PICTURE)) {
    const rest = phrase(text.slice(SAME_PICTURE.length))
    return rest && `the same picture; ${rest}`
  }
  const found = PHRASES.find(([pattern]) => pattern.test(text))
  return found && text.replace(...found)
}
/** What the converter says of the place on a page, before the words that are there. */
const PLACES: Record<string, string> = { 之後: ' (after it)', 標題: ' (title)' }
/** Without a file and numbers, the page is not known. */
const pagesIn = (file?: string, numbers?: string) => (file && numbers ? `${file} page ${numbers.replaceAll('、', ', ')}` : 'Page not known')

type Wording = [RegExp, string | ((all: string, found: string) => string)]
const UNPAINTED: Wording[] = [[/（沒有放入(「[^」]*」)）$/, ' (left out: $1)']]
// Each keeps the words of the book between its brackets.
const BLANK_LINES: Wording[] = [[/之前空 (\d+) 行$/, ': $1 blank lines before it']]
const OVERSET: Wording[] = [
  [/⋯⋯」（(\d+) 字）/, '⋯⋯」 ($1 characters)'],
  [/，正文在 PDF 第 ([\d、]+) 頁/, (_, numbers) => `; in the text on ${pagesIn('PDF', numbers)}`],
  [/；正文沒有的字句：(?=「)/, '; words that the text lacks: '],
]
const LOST: Wording[] = [[/^刪 (\d+) 字，增 (\d+) 字$/, '$1 characters lost, $2 added']]
const HEADS: Wording[] = [[/^(「.*」)：PDF 第 ([^ ]+) 頁$/, '$1: PDF page $2'], [/、(?=[^」]*$)/g, ', ']]
/** What may be in the details of any item. */
const ANYWHERE: Wording[] = [[/^註釋(?:：|(?=「))/, 'Note: '], [/^⋯⋯另有 (\d+) 處$/, '⋯⋯and $1 more places']]
const DETAILS: Record<string, Wording[]> = {
  'blank-lines-dropped': BLANK_LINES,
  'blank-lines-kept': BLANK_LINES,
  'links-on-words': [[/」連到 (?=\S+$)/, '」 links to ']],
  'overset-kept': OVERSET,
  'overset-repeated': OVERSET,
  'conservation-failed': LOST,
  'pages-unsure': [[/^相差 (-?\d+) 頁；(\d+)／(\d+)$/, '$1 pages apart; $2 of $3 texts agree']],
  'versions-differ': [
    [/^INDD 有 (\d+) 頁正文在 PDF 沒有對應的頁，EPUB 已保留這些文字$/, '$1 pages of text in the INDD have no page in the PDF. The EPUB keeps this text'],
    [/^(INDD page .*?):? ?在 PDF 沒有，EPUB 已保留這些頁的文字；如是書衣，請自行刪去$/, '$1: not in the PDF. The EPUB keeps the text of these pages; please delete it if it is the jacket'],
    [/^PDF 少了 INDD 第 ([^ ]+) 頁$/, 'The PDF lacks INDD page $1'], [/(?<=^The PDF lacks .*)、/g, ', '],
    [/^約 (\d+)% 的段落在 PDF 的次序不同，EPUB 按 INDD 排列$/, 'About $1% of the paragraphs are in another order in the PDF. The EPUB follows the INDD'],
    [/^各章在兩份檔案相差的頁數不一$/, 'The two files differ by another number of pages from chapter to chapter'],
  ],
  'contents-wording': [[/」，正文是「/, '」, in the text「']],
  'jacket-added': [[/^(「.*」)：標題照書衣$/, '$1: the title of the jacket'], [/^(「.*」)：頁上沒有標題，名稱只在目錄$/, '$1: only in the table of contents, as the page has no title'], [/^(「.*」)：標題是加上的$/, '$1: a title that was added']],
  'jacket-left-out': [[/^(INDD page [^:（]*)（書衣稱為(「[^」]*」)）：/, '$1 (called $2 on the jacket): '], [/(?<=」)，共 (\d+) 字$/, ', $1 characters']],
  'picture-words-left': [[/圖內 (\d+) 段文字/, '$1 pieces of text in the picture'], [/，圖說(?=「)/, ', caption '], [/圖說(?=「)/, 'caption ']],
  'labels-in-text': [[/^(PDF page [^:]*: )(\d+) 個標籤，圖已放入（(.*)）$/, '$1labels: $2; the picture is in the EPUB ($3)'], [/^(PDF page [^:]*: )(\d+) 個標籤，圖沒有放入或不完整（(.*)）$/, '$1labels: $2; the picture is missing or not complete ($3)']],
  'pictures-halved': [[/: 圖的一半沒有放入$/, ': one half of the picture is not in the EPUB'], [/: 的圖已放入，(?:PDF )?第 ([^ ]+) 頁的另一半沒有放入$/, ': the picture is in the EPUB, but not its other half on PDF page $1']],
  'pictures-with-text': [[/^(PDF page [^:]*: )圖和文字未能分開，圖和正文各有一份：(?=「)/, '$1the picture and the text could not be told apart; both have: '], [/(?<=」)等 (\d+) 段$/, ' and others, $1 paragraphs in all']],
  // The name of a picture may have brackets of its own or no file type.
  'pictures-skipped': [[/(?<=^(?:PDF|INDD) page [^:]*: )[^（]+(?=（.+）$)/, said => phrase(said) ?? said]],
  'pictures-lapped': [[/相片互相遮疊$/, 'photographs overlap']],
  'title-aligns': [[/」靠右$/, '」 to the right'], [/」靠左$/, '」 to the left'], [/」置中$/, '」 in the middle']],
  'contents-differs': [[/」，正文是「/, '」, in the text「']],
  'imprint-differs': [[/^兩邊不同：INDD(「.*」)，PDF(「.*」)$/, 'Different: INDD$1, PDF$2'], [/^只在 INDD，已保留：/, 'Only in the INDD, kept: '], [/^只在 PDF，沒有放入：/, 'Only in the PDF, left out: ']],
  'signs-unsure': [
    [/註釋：(?=「|只有)/, 'Note: '],
    [/(「[^」]*」)後面(?=的符號|可能欠)/, 'after $1, '], [/(「[^」]*」)前面(?=的符號|可能欠)/, 'before $1, '], [/只有符號的一行(?=的符號|可能欠)/, 'on a line of signs alone, '],
    [/的符號(.*)是按同類符號補上$/, 'the sign$1 is put in after others like it'], [/可能欠一個符號(.*)$/, 'a sign may be missing:$1'],
  ],
  'note-mark-alone': [[/、(?=[^「]*，「)/g, ', '], [/，(「.*」)之後$/, ', after $1']],
  'sentence-unjoined': [[/^章名未能確定：/, 'Chapter not known: ']],
  'heads-kept': HEADS,
  'heads-large': HEADS,
  'unpainted-letters': UNPAINTED,
  'unpainted-unsure': UNPAINTED,
}

// Words of the book, which follow a page, stay as they are.
function lineInEnglish(line: string): string {
  const after = /^(?:(PDF|INDD) 第 ([^ ]+) 頁|頁碼未能確定)(的目次|之後(?=：)|標題(?=「))?(：?)(.*)$/.exec(line)
  if (after) {
    const [, file, numbers, place = '', colon, rest] = after
    // The name of a picture's file may follow.
    const [, said, name] = /^(.*?)(（[^（）]*\.\w+）)?$/.exec(rest!)!
    // A word right after a number would be taken for part of it.
    const gap = colon || PLACES[place] || phrase(said!) || /^\p{L}/u.test(said!) ? ': ' : ''
    return `${pagesIn(file, numbers)}${PLACES[place] ?? ''}${gap}${phrase(said!) ?? said}${name ?? ''}`.replace(/: $/, '')
  }
  const before = /^(.+)：(?:(PDF|INDD) 第 ([^ ]+) 頁|頁碼未能確定)$/.exec(line)
  const said = before && phrase(before[1]!)
  return said ? `${said}: ${pagesIn(before[2], before[3])}` : line
}

export function inEnglish(item: ReportItem): ReportItem {
  const leftOut = leftOutInEnglish(item)
  if (leftOut) { return leftOut }
  const numbers = item.code === 'font-differs'
    ? [...item.message.matchAll(/(?:INDD|PDF) 是(明體|黑體|楷體|仿宋)/g)].map(([, name]) => TYPEFACES[name!]!)
    : item.message.match(/\d+/g) ?? []
  const message = VARIANTS[item.code]?.find(([words]) => item.message.includes(words))?.[1] ?? MESSAGES[item.code]
  // Where a page of the PDF has two of the book, its own number of pages follows.
  const [, files] = /（PDF 檔有 (\d+) 頁，跨頁當作兩頁計算）/.exec(item.message) ?? []
  // A message with fewer numbers than its English one has changed, and is better as it is.
  const isKnown = !!message && (!!item.pages || !message.includes('$pages')) && [...message.matchAll(/\$(\d)/g)].every(([, n]) => numbers[Number(n) - 1] !== undefined)
  return {
    ...item,
    message: isKnown ? message.replace('$pages', (item.pages ?? []).join(', ')).replace(/\$(\d)/g, (_, n: string) => numbers[Number(n) - 1]!).replace(/(?<=the PDF has \d+)(?=,)/, files ? ` (${files} in the file, with each spread counted as two)` : '') : item.message,
    ...(item.detail !== undefined && { detail: item.detail.split('\n').map(line => pairLineInEnglish(line) ?? lineInEnglish(line)).map(line => [...DETAILS[item.code] ?? [], ...ANYWHERE].reduce((said, [pattern, english]) => said.replace(pattern, english as string), line)).join('\n') }),
  }
}
