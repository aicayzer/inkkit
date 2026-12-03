import Foundation

extension RichTextDocument {
    /// The deepest list nesting RTF can hold (`\ilvl` 0 to 8).
    public static let maximumListDepth = 9

    /// The most columns, and cells, a table may have; the writer refuses a larger table, as the reader does.
    public static let maximumTableColumns = 1_000
    public static let maximumTableCells = 100_000

    /// The largest first number of an ordered list; RTF's `\levelstartat` is 32-bit.
    public static let maximumListStart = 2_147_483_647

    static let forbiddenScalars: Set<Unicode.Scalar> = [
        "\u{0}", "\n", "\r", "\u{0B}", "\u{0C}", "\u{85}", "\u{2028}", "\u{2029}", "\u{FFFC}",
    ]

    static func linkProblem(_ href: String) -> String? {
        if href.isEmpty { return "a link needs an address" }
        if href.unicodeScalars.contains(where: { $0.properties.generalCategory == .control }) {
            return "a link address cannot hold a control character"
        }
        if let bad = href.unicodeScalars.first(where: forbiddenScalars.contains) {
            let code = String(bad.value, radix: 16, uppercase: true)
            return "a link address cannot hold U+\(String(repeating: "0", count: max(0, 4 - code.count)) + code)"
        }
        return nil
    }

    /// Checks the document and returns its canonical form: marks sorted, equal adjacent runs merged, text in NFC, `underline` dropped from link runs and a list `start` of 1 omitted.
    ///
    /// - Throws: ``RTFConversionError/invalidDocument(_:)`` naming the first problem, such as a version other than 1, an empty run, a forbidden character or a list or table beyond the limits above.
    public func canonicalized() throws(RTFConversionError) -> RichTextDocument {
        guard version == Self.currentVersion else {
            throw .invalidDocument("version \(version) is not supported; the version must be 1")
        }
        var canonical = RichTextDocument(blocks: [])
        canonical.blocks = try blocks.enumerated().map { index, block throws(RTFConversionError) in
            try Self.canonical(block, at: "blocks[\(index)]", listDepth: 0)
        }
        return canonical
    }

    /// Checks the document without changing it.
    ///
    /// - Throws: ``RTFConversionError/invalidDocument(_:)`` naming the first problem.
    public func validate() throws(RTFConversionError) {
        _ = try canonicalized()
    }

    private static func canonical(
        _ block: Block, at path: String, listDepth: Int
    ) throws(RTFConversionError) -> Block {
        switch block {
        case .paragraph(let paragraph):
            return .paragraph(.init(try canonical(paragraph.content, at: "\(path).content"), align: paragraph.align))
        case .list(let list):
            return .list(try canonical(list, at: path, depth: listDepth + 1))
        case .table(let table):
            guard listDepth == 0 else {
                throw .invalidDocument("\(path): a table cannot be inside a list item")
            }
            guard let width = table.rows.first?.count else {
                throw .invalidDocument("\(path).rows: a table needs at least one row")
            }
            guard width > 0 else {
                throw .invalidDocument("\(path).rows[0]: a table row needs at least one cell")
            }
            guard width <= maximumTableColumns else {
                throw .invalidDocument(
                    "\(path).rows[0]: a table can have at most \(maximumTableColumns) columns, but the first row has \(width)")
            }
            let (cellCount, overflow) = table.rows.count.multipliedReportingOverflow(by: width)
            guard !overflow, cellCount <= maximumTableCells else {
                throw .invalidDocument(
                    "\(path).rows: a table can have at most \(maximumTableCells) cells, but this one has \(overflow ? "more" : String(cellCount))")
            }
            var rows: [[Cell]] = []
            for (rowIndex, row) in table.rows.enumerated() {
                guard row.count == width else {
                    throw .invalidDocument(
                        "\(path).rows[\(rowIndex)]: the row has \(row.count) cells, but the first row has \(width)")
                }
                var cells: [Cell] = []
                for (cellIndex, cell) in row.enumerated() {
                    cells.append(Cell(try canonical(cell.content, at: "\(path).rows[\(rowIndex)][\(cellIndex)].content")))
                }
                rows.append(cells)
            }
            return .table(.init(rows: rows))
        }
    }

    private static func canonical(_ list: List, at path: String, depth: Int) throws(RTFConversionError) -> List {
        guard depth <= maximumListDepth else {
            throw .invalidDocument("\(path): lists nest deeper than \(maximumListDepth) levels")
        }
        var start = list.start
        if let value = start {
            guard list.ordered else {
                throw .invalidDocument("\(path).start: only an ordered list has a start")
            }
            guard value >= 1 else {
                throw .invalidDocument("\(path).start: the start must be at least 1")
            }
            guard value <= maximumListStart else {
                throw .invalidDocument("\(path).start: the start must be at most \(maximumListStart)")
            }
            if value == 1 { start = nil }
        }
        guard !list.items.isEmpty else {
            throw .invalidDocument("\(path).items: a list needs at least one item")
        }
        var items: [ListItem] = []
        for (itemIndex, item) in list.items.enumerated() {
            let itemPath = "\(path).items[\(itemIndex)].blocks"
            guard case .paragraph? = item.blocks.first else {
                throw .invalidDocument("\(itemPath)[0]: a list item must start with a paragraph")
            }
            var blocks: [Block] = []
            for (blockIndex, block) in item.blocks.enumerated() {
                if blockIndex > 0 {
                    guard case .list = block else {
                        throw .invalidDocument(
                            "\(itemPath)[\(blockIndex)]: after its paragraph, a list item can hold only lists")
                    }
                }
                blocks.append(try canonical(block, at: "\(itemPath)[\(blockIndex)]", listDepth: depth))
            }
            items.append(ListItem(blocks: blocks))
        }
        return List(ordered: list.ordered, start: start, items: items)
    }

    static func canonical(_ content: [Inline], at path: String) throws(RTFConversionError) -> [Inline] {
        var builder = InlineBuilder()
        for (index, inline) in content.enumerated() {
            switch inline {
            case .lineBreak:
                builder.appendBreak()
            case .text(let text, let marks):
                let runPath = "\(path)[\(index)]"
                guard !text.isEmpty else {
                    throw .invalidDocument("\(runPath).text: a text run cannot be empty")
                }
                if let bad = text.unicodeScalars.first(where: forbiddenScalars.contains) {
                    let code = String(bad.value, radix: 16, uppercase: true)
                    throw .invalidDocument(
                        "\(runPath).text: text cannot hold U+\(String(repeating: "0", count: max(0, 4 - code.count)) + code)")
                }
                builder.append(text, marks: try canonical(marks, at: "\(runPath).marks"))
            }
        }
        // Normalize after merging: joining two NFC strings can compose further.
        return builder.content.map { inline in
            guard case .text(let text, let marks) = inline else { return inline }
            return .text(text.precomposedStringWithCanonicalMapping, marks: marks)
        }
    }

    private static func canonical(_ marks: [Mark], at path: String) throws(RTFConversionError) -> [Mark] {
        let sorted = marks.sorted()
        var types = Set<String>()
        for mark in sorted {
            guard types.insert(mark.typeName).inserted else {
                throw .invalidDocument("\(path): the \(mark.typeName) mark appears more than once")
            }
            if case .link(let href) = mark {
                if let problem = linkProblem(href) {
                    throw .invalidDocument("\(path): \(problem)")
                }
            }
        }
        if types.contains("superscript") && types.contains("subscript") {
            throw .invalidDocument("\(path): a run cannot be both superscript and subscript")
        }
        if types.contains("link") {
            return sorted.filter { $0 != .underline }
        }
        return sorted
    }
}

struct InlineBuilder {
    private(set) var content: [RichTextDocument.Inline] = []

    mutating func append(_ text: String, marks: [RichTextDocument.Mark]) {
        guard !text.isEmpty else { return }
        if case .text(let previous, let previousMarks)? = content.last, previousMarks == marks {
            content[content.count - 1] = .text(previous + text, marks: marks)
        } else {
            content.append(.text(text, marks: marks))
        }
    }

    mutating func appendBreak() {
        content.append(.lineBreak)
    }
}
