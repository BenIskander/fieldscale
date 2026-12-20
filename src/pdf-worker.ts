import source from "pdfjs-dist/build/pdf.worker.min.mjs?raw";
// A single document-lifetime URL permits new PDF sessions even if loopback drops.
const worker = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
export default worker;
