// Small, deterministic test files with a real cross-reference table.
import { deflateSync } from "node:zlib";
export function report({
  pages = 3,
  scan = false,
  locked = false,
  image = 0,
  label = "Load",
  width = 420,
} = {}) {
  const raster =
    image && image <= 2048
      ? deflateSync(Buffer.alloc(image * image, 80)).toString("hex") + ">"
      : "00>";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] >> >>",
    "<< /Type /Pages /Count " +
      pages +
      " /Kids [" +
      Array.from({ length: pages }, (_, i) => 8 + 2 * i + " 0 R").join(" ") +
      "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Annot /Subtype /Link /Rect [20 400 320 500] /A << /S /URI /URI (https://outside.invalid/) >> >>",
    "<< /Type /Annot /Subtype /Widget /FT /Tx /T (notes) /Rect [20 330 320 370] >>",
    "<< /Filter /Standard /V 1 /R 2 /O <" +
      "00".repeat(32) +
      "> /U <" +
      "00".repeat(32) +
      "> /P -4 >>",
    "<< /Type /XObject /Subtype /Image /ColorSpace /DeviceGray /Width " +
      image +
      " /Height " +
      image +
      " /BitsPerComponent 8 /Filter [/ASCIIHexDecode /FlateDecode] /Length " +
      raster.length +
      " >>\nstream\n" +
      raster +
      "\nendstream",
  ];
  for (let n = 1; n <= pages; n++) {
    const content = [
      "0 0 1 rg 0 0 100 100 re f",
      "0.1 0.2 0.3 rg",
      scan
        ? ""
        : "BT /F1 22 Tf 24 470 Td (" +
          label +
          " report " +
          n +
          ") Tj 0 -45 Td /F1 14 Tf (Maximum load: 500 N) Tj ET",
      image ? "q 30 0 0 30 40 170 cm /Im Do Q" : "",
    ].join("\n");
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
        (n === 2 ? 500 : width) +
        " 560] /Resources << /Font << /F1 3 0 R >> /XObject << /Im 7 0 R >> >> /Annots [4 0 R 5 0 R] /Contents " +
        (9 + 2 * (n - 1)) +
        " 0 R >>",
      "<< /Length " +
        content.length +
        " >>\nstream\n" +
        content +
        "\nendstream",
    );
  }
  let file = "%PDF-1.6\n",
    xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  objects.forEach((v, i) => {
    xref += String(file.length).padStart(10, "0") + " 00000 n \n";
    file += i + 1 + " 0 obj\n" + v + "\nendobj\n";
  });
  return Buffer.from(
    file +
      xref +
      "trailer\n<< /Size " +
      (objects.length + 1) +
      " /Root 1 0 R " +
      (locked ? "/Encrypt 6 0 R /ID [<abcd><abcd>]" : "") +
      " >>\nstartxref\n" +
      file.length +
      "\n%%EOF\n",
  );
}
