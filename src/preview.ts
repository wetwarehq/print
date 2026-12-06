import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";
import pdfiumWasm from "@embedpdf/pdfium/pdfium.wasm";
import { ColorType, encode } from "@cf-wasm/png";

export const PREVIEW_PX = 1200;

let ready: Promise<{ lib: WrappedPdfiumModule; memory: () => Uint8Array }> | undefined;

function pdfium() {
  ready ??= (async () => {
    let mem: WebAssembly.Memory | undefined;
    const lib = await init({
      instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => {
        WebAssembly.instantiate(pdfiumWasm, imports).then((inst) => {
          mem = inst.exports.memory as WebAssembly.Memory;
          done(inst, pdfiumWasm);
        });
        return {};
      },
    } as never);
    lib.PDFiumExt_Init();
    return { lib, memory: () => new Uint8Array(mem!.buffer) };
  })();
  ready.catch(() => (ready = undefined));
  return ready;
}

// First page of the poster as a PNG, longest side PREVIEW_PX, on white.
export async function renderPreview(pdf: Uint8Array): Promise<Uint8Array | null> {
  const { lib, memory } = await pdfium();
  const { malloc, free } = lib.pdfium.wasmExports;
  const buf = malloc(pdf.byteLength);
  memory().set(pdf, buf);
  const doc = lib.FPDF_LoadMemDocument(buf, pdf.byteLength, "");
  try {
    if (!doc) return null;
    const page = lib.FPDF_LoadPage(doc, 0);
    if (!page) return null;
    try {
      const w = lib.FPDF_GetPageWidthF(page);
      const h = lib.FPDF_GetPageHeightF(page);
      const scale = PREVIEW_PX / Math.max(w, h);
      const pw = Math.max(1, Math.round(w * scale));
      const ph = Math.max(1, Math.round(h * scale));
      const bmp = lib.FPDFBitmap_Create(pw, ph, 0);
      try {
        lib.FPDFBitmap_FillRect(bmp, 0, 0, pw, ph, 0xffffffff);
        // FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER: draw annotations, write RGBA instead of BGRA.
        lib.FPDF_RenderPageBitmap(bmp, page, 0, 0, pw, ph, 0, 0x01 | 0x10);
        const stride = lib.FPDFBitmap_GetStride(bmp);
        const src = memory().subarray(lib.FPDFBitmap_GetBuffer(bmp));
        const rgb = new Uint8Array(pw * ph * 3);
        for (let y = 0; y < ph; y++) {
          for (let x = 0; x < pw; x++) {
            const s = y * stride + x * 4;
            const d = (y * pw + x) * 3;
            rgb[d] = src[s]!;
            rgb[d + 1] = src[s + 1]!;
            rgb[d + 2] = src[s + 2]!;
          }
        }
        return encode(rgb, pw, ph, { color: ColorType.RGB });
      } finally {
        lib.FPDFBitmap_Destroy(bmp);
      }
    } finally {
      lib.FPDF_ClosePage(page);
    }
  } finally {
    if (doc) lib.FPDF_CloseDocument(doc);
    free(buf);
  }
}
