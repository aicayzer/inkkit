import Foundation
#if canImport(AppKit)
import AppKit
#elseif canImport(UIKit)
import UIKit
#endif

// The system's RTF writer percent-encodes link addresses (`http://[` returns as `http://%5B`), so the writer also records each exact address in an `{\*\inkkitlinks …}` destination, which other RTF readers skip.
// The reader uses the record only when it matches the links the system read, and otherwise ignores it.
enum LinkAddresses {
    private static let destination = "inkkitlinks"

    static let maximumEntries = 100_000
    static let maximumAddressLength = 65_536

    // MARK: Writing

    static func linkValue(_ href: String) -> Any {
        if let url = URL(string: href), url.absoluteString == href { return url }
        return href
    }

    static func record(_ hrefs: [String], in data: Data) -> Data {
        guard !hrefs.isEmpty, let end = data.lastIndex(of: UInt8(ascii: "}")) else { return data }
        var group = "{\\*\\\(destination)\\uc0 "
        for href in hrefs { group += "{\\inkkithref \(escaped(href))}" }
        group += "}"
        var output = data
        output.insert(contentsOf: Data(group.utf8), at: end)
        return output
    }

    private static func escaped(_ text: String) -> String {
        var out = ""
        for unit in text.utf16 {
            switch unit {
            case 0x5C, 0x7B, 0x7D:
                out += "\\" + String(UnicodeScalar(UInt8(unit)))
            case 0x20..<0x7F:
                out += String(UnicodeScalar(UInt8(unit)))
            default:
                out += "\\u\(Int16(bitPattern: unit)) "
            }
        }
        return out
    }

    // MARK: Reading

    static func readBack(_ href: String) -> String? {
        let source = NSAttributedString(string: "x", attributes: [.link: linkValue(href)])
        guard let data = try? source.data(
            from: NSRange(location: 0, length: source.length),
            documentAttributes: [.documentType: NSAttributedString.DocumentType.rtf]),
            let read = try? NSAttributedString(
                data: data, options: [.documentType: NSAttributedString.DocumentType.rtf], documentAttributes: nil),
            read.length > 0
        else { return nil }
        switch read.attribute(.link, at: 0, effectiveRange: nil) {
        case let url as URL: return url.absoluteString
        case let string as String: return string
        default: return nil
        }
    }

    static func addresses(in data: Data, for found: [String]) -> [String]? {
        guard !found.isEmpty, let entries = entries(in: data), entries.count == found.count else { return nil }
        for (entry, read) in zip(entries, found) {
            guard RichTextDocument.linkProblem(entry) == nil, readBack(entry) == read else { return nil }
        }
        return entries
    }

    static func entries(in data: Data) -> [String]? {
        let marker = Array("{\\*\\\(destination)".utf8)
        return data.withUnsafeBytes { raw -> [String]? in
            let bytes = raw.bindMemory(to: UInt8.self)
            guard let start = firstIndex(of: marker, in: bytes) else { return nil }
            var parser = Parser(bytes: bytes, index: start + marker.count)
            return parser.entries()
        }
    }

    private static func firstIndex(of marker: [UInt8], in bytes: UnsafeBufferPointer<UInt8>) -> Int? {
        guard !marker.isEmpty, bytes.count >= marker.count else { return nil }
        var index = 0
        while index <= bytes.count - marker.count {
            var matches = true
            for offset in 0..<marker.count where bytes[index + offset] != marker[offset] {
                matches = false
                break
            }
            if matches { return index }
            index += 1
        }
        return nil
    }

    private struct Parser {
        let bytes: UnsafeBufferPointer<UInt8>
        var index: Int

        private var current: UInt8? { index < bytes.count ? bytes[index] : nil }

        mutating func entries() -> [String]? {
            skipSpaces()
            guard word() == "uc", parameter() == 0 else { return nil }
            var entries: [String] = []
            while true {
                skipSpaces()
                switch current {
                case UInt8(ascii: "}"):
                    index += 1
                    return entries
                case UInt8(ascii: "{"):
                    index += 1
                    guard entries.count < LinkAddresses.maximumEntries,
                          word() == "inkkithref",
                          let text = text()
                    else { return nil }
                    entries.append(text)
                default:
                    return nil
                }
            }
        }

        private mutating func skipSpaces() {
            while let byte = current, byte == 0x20 || byte == 0x0A || byte == 0x0D || byte == 0x09 { index += 1 }
        }

        private mutating func word() -> String? {
            guard current == UInt8(ascii: "\\") else { return nil }
            index += 1
            var name = ""
            while let byte = current, (byte >= 0x41 && byte <= 0x5A) || (byte >= 0x61 && byte <= 0x7A) {
                guard name.utf8.count < 32 else { return nil }
                name.unicodeScalars.append(UnicodeScalar(byte))
                index += 1
            }
            return name.isEmpty ? nil : name
        }

        private mutating func parameter() -> Int? {
            var negative = false
            if current == UInt8(ascii: "-") {
                negative = true
                index += 1
            }
            var value = 0
            var digits = 0
            while let byte = current, byte >= 0x30, byte <= 0x39 {
                digits += 1
                // Five digits hold any UTF-16 unit.
                guard digits <= 5 else { return nil }
                value = value * 10 + Int(byte - 0x30)
                index += 1
            }
            guard digits > 0 else { return nil }
            if current == 0x20 { index += 1 }
            let signed = negative ? -value : value
            return signed >= Int(Int16.min) && signed <= Int(UInt16.max) ? signed : nil
        }

        private mutating func text() -> String? {
            if current == 0x20 { index += 1 }
            var units: [UInt16] = []
            while let byte = current {
                guard units.count <= LinkAddresses.maximumAddressLength else { return nil }
                switch byte {
                case UInt8(ascii: "}"):
                    index += 1
                    return String(decoding: units, as: UTF16.self)
                case UInt8(ascii: "{"):
                    return nil
                case UInt8(ascii: "\\"):
                    guard index + 1 < bytes.count else { return nil }
                    let next = bytes[index + 1]
                    if next == UInt8(ascii: "\\") || next == UInt8(ascii: "{") || next == UInt8(ascii: "}") {
                        units.append(UInt16(next))
                        index += 2
                        continue
                    }
                    guard word() == "u", let value = parameter() else { return nil }
                    units.append(UInt16(truncatingIfNeeded: value))
                case 0x20..<0x7F:
                    units.append(UInt16(byte))
                    index += 1
                default:
                    return nil
                }
            }
            return nil
        }
    }

    static func hrefs(of document: RichTextDocument) -> [String] {
        var found: [String] = []
        _ = mapLinks(document) { href in
            found.append(href)
            return href
        }
        return found
    }

    static func restore(_ document: RichTextDocument, addresses: [String]) -> RichTextDocument {
        var next = addresses.makeIterator()
        return mapLinks(document) { href in next.next() ?? href }
    }

    // Word writes bookmark links as `HYPERLINK \l "name"`, which the system reader percent-encodes to a `%5C` prefix.
    static func removingBookmarkLinks(_ document: RichTextDocument) -> RichTextDocument {
        mapLinks(document) { href in href.hasPrefix("%5C") ? nil : href }
    }

    private static func mapLinks(
        _ document: RichTextDocument, _ transform: (String) -> String?
    ) -> RichTextDocument {
        typealias Doc = RichTextDocument
        func inlines(_ content: [Doc.Inline]) -> [Doc.Inline] {
            var previous: String?
            var replacement: String? = ""
            return content.map { inline in
                guard case .text(let text, let marks) = inline,
                      let href = marks.lazy.compactMap({ mark -> String? in
                          if case .link(let href) = mark { return href }
                          return nil
                      }).first
                else {
                    previous = nil
                    return inline
                }
                if href != previous {
                    previous = href
                    replacement = transform(href)
                }
                return .text(text, marks: marks.compactMap { mark in
                    guard case .link = mark else { return mark }
                    return replacement.map { .link(href: $0) }
                })
            }
        }
        func block(_ item: Doc.Block) -> Doc.Block {
            switch item {
            case .paragraph(let paragraph):
                return .paragraph(Doc.Paragraph(inlines(paragraph.content), align: paragraph.align))
            case .list(let list):
                return .list(Doc.List(
                    ordered: list.ordered, start: list.start,
                    items: list.items.map { Doc.ListItem(blocks: $0.blocks.map(block)) }))
            case .table(let table):
                return .table(Doc.Table(rows: table.rows.map { $0.map { Doc.Cell(inlines($0.content)) } }))
            }
        }
        return Doc(blocks: document.blocks.map(block))
    }
}
