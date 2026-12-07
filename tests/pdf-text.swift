// Prints the text of a PDF as macOS reads it, page by page.
import PDFKit
let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
for i in 0..<doc.pageCount { print(doc.page(at: i)?.string ?? "") }
