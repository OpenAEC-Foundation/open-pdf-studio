import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import {
  isAfbeeldingNaam, isAfbeeldingBestand, paginaMaatVoorAfbeelding,
  afbeeldingNaarPdfBytes,
} from './image-to-pdf.js';

// Een PNG van 2 x 1 pixel.
const PNG_2X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR4nGP4z8Dwn4EBDAAZ/wL+QDEPzAAAAABJRU5ErkJggg==', 'base64'));

// Een JPEG van 4 x 2 pixels.
const JPEG_4X2 = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQYHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDgKKKK+YP3E//Z', 'base64'));

test('isAfbeeldingNaam: afbeeldingen ja (ook gif, bmp, webp), pdf en niets nee', () => {
  for (const naam of ['/a/b/foto.PNG', 'C:\\x\\foto.jpeg', 'a.gif', 'a.BMP', 'a.webp', 'a.jpe', 'a.jfif']) {
    assert.equal(isAfbeeldingNaam(naam), true, naam);
  }
  assert.equal(isAfbeeldingNaam('plan.pdf'), false);
  assert.equal(isAfbeeldingNaam('zonder-extensie'), false);
  assert.equal(isAfbeeldingNaam(''), false);
  assert.equal(isAfbeeldingNaam(undefined), false);
});

test('isAfbeeldingBestand: de naam, of het mimetype bij een drop uit een browser', () => {
  assert.equal(isAfbeeldingBestand({ name: 'foto.png', type: '' }), true);
  assert.equal(isAfbeeldingBestand({ name: 'download', type: 'image/gif' }), true);
  assert.equal(isAfbeeldingBestand({ name: 'plan.pdf', type: 'application/pdf' }), false);
  assert.equal(isAfbeeldingBestand(null), false);
});

test('paginaMaatVoorAfbeelding: de afbeelding op 96 dpi', () => {
  assert.deepEqual(paginaMaatVoorAfbeelding(800, 600), { breedte: 600, hoogte: 450 });
});

test('afbeeldingNaarPdfBytes: één pagina op de maat van de afbeelding', async () => {
  const bytes = await afbeeldingNaarPdfBytes(PNG_2X1);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  const { width, height } = pdf.getPage(0).getSize();
  assert.ok(Math.abs(width - 1.5) < 1e-6 && Math.abs(height - 0.75) < 1e-6);
});

test('afbeeldingNaarPdfBytes: jpeg gaat er zoals het is in, met de naam als titel', async () => {
  const bytes = await afbeeldingNaarPdfBytes(JPEG_4X2, 'C:\\foto\'s\\gevel.jpg');
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  const { width, height } = pdf.getPage(0).getSize();
  assert.ok(Math.abs(width - 3) < 1e-6 && Math.abs(height - 1.5) < 1e-6);
  assert.equal(pdf.getTitle(), 'gevel');
});

test('afbeeldingNaarPdfBytes: het formaat komt uit de bytes, niet uit de naam', async () => {
  const pdf = await PDFDocument.load(await afbeeldingNaarPdfBytes(PNG_2X1, 'eigenlijk-een.png.gif'));
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(pdf.getTitle(), 'eigenlijk-een.png');
});
