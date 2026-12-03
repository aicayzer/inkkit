import Foundation

/// Converts RTF to and from ``RichTextDocument``. It drops fonts, sizes, colors, indents and spacing, and throws ``RTFConversionError`` rather than drop content. The functions do not need the main thread.
public enum RTFConverter {
    /// Reads an RTF document.
    ///
    /// - Throws: ``RTFConversionError/notRTF``, ``RTFConversionError/unreadable`` or ``RTFConversionError/unsupportedContent(_:)``.
    public static func document(fromRTF data: Data) throws(RTFConversionError) -> RichTextDocument {
        try RTFReader.document(from: data)
    }

    /// Reads an RTF file.
    ///
    /// - Throws: As ``document(fromRTF:)``; a directory is ``RTFConversionError/notRTF`` and an unreadable file is ``RTFConversionError/unreadable``.
    public static func document(contentsOf url: URL) throws(RTFConversionError) -> RichTextDocument {
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory), isDirectory.boolValue {
            throw .notRTF
        }
        let data: Data
        do {
            data = try Data(contentsOf: url)
        } catch {
            throw .unreadable
        }
        return try document(fromRTF: data)
    }

    /// Writes a document as RTF.
    ///
    /// - Throws: ``RTFConversionError/invalidDocument(_:)``, ``RTFConversionError/unsupportedContent(_:)`` for a table on iOS, or ``RTFConversionError/writeFailed``.
    public static func rtfData(from document: RichTextDocument) throws(RTFConversionError) -> Data {
        try RTFWriter.rtfData(from: document)
    }
}
