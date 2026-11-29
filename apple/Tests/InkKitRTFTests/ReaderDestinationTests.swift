import Foundation
import Testing
@testable import InkKitRTF
#if canImport(AppKit)
import AppKit
#elseif canImport(UIKit)
import UIKit
#endif

/// The scan decides which groups the system reader skips by reading the source, and the reader
/// has no such rule written down. These tests run the real reader on the words the scan relies on,
/// so a word the reader treats differently, here or in a later system, fails them.
@Suite("Destinations the reader skips")
struct ReaderDestinationTests {
    /// The text the reader shows for a whole document, or nil when it refuses it.
    private static func readerText(_ rtf: String) -> String? {
        try? NSAttributedString(
            data: Data(rtf.utf8), options: [.documentType: NSAttributedString.DocumentType.rtf],
            documentAttributes: nil
        ).string
    }

    /// Whether the reader shows the marker text of a group written as `{<group>}` between two letters.
    private static func readerShows(_ group: String) -> Bool {
        readerText(#"{\rtf1\ansi A{"# + group + #"}B}"#)?.contains("QQ") ?? false
    }

    /// What the conversion reports for the same document, or nil when it converts.
    private static func refusal(_ group: String) -> Set<RTFConversionError.UnsupportedContent>? {
        do {
            _ = try RTFConverter.document(fromRTF: Data((#"{\rtf1\ansi A{"# + group + #"}B}"#).utf8))
            return nil
        } catch {
            if case .unsupportedContent(let kinds) = error { return Set(kinds) }
            return []
        }
    }

    private static let bodies: [(text: String, kind: RTFConversionError.UnsupportedContent)] = [
        (#"\v QQ"#, .hiddenText), (#"\deleted QQ"#, .trackedChanges),
    ]

    @Test("Every word the scan skips is skipped by the reader, bare and after \\*", arguments: RTFSource.skippedDestinationWords.sorted())
    func skippedWordsAreSkipped(word: String) throws {
        for lead in ["", #"\*"#] {
            for body in Self.bodies {
                let group = lead + #"\"# + word + " " + body.text
                #expect(!Self.readerShows(group), "The reader shows the text in {\(group)}")
                #expect(Self.refusal(group) == nil, "{\(group)} is refused, but the reader skips it")
            }
        }
    }

    @Test("Every word the scan treats as shown after \\* is shown by the reader")
    func shownWordsAreShown() {
        var wrong: [String] = []
        for word in RTFSource.wordsShownAfterStar.sorted() where !Self.readerShows(#"\*\"# + word + #" \v QQ"#) {
            wrong.append(word)
        }
        #expect(wrong.isEmpty, "The reader skips \\* before: \(wrong)")
    }

    @Test("The reader skips \\* before every word of up to four letters that the scan does not list")
    func unlistedWordsAreSkipped() {
        let letters = Array("abcdefghijklmnopqrstuvwxyz")
        var shown: [String] = []
        func check(_ word: String) {
            // \bin reads its length from the text, and a nested \rtf starts a document.
            guard word != "bin", !RTFSource.wordsShownAfterStar.contains(word) else { return }
            if Self.readerShows(#"\*\"# + word + #" \v QQ"#) { shown.append(word) }
        }
        for a in letters {
            check(String(a))
            for b in letters {
                check(String([a, b]))
                for c in letters {
                    check(String([a, b, c]))
                    for d in letters { check(String([a, b, c, d])) }
                }
            }
        }
        #expect(shown.isEmpty, "The reader shows text after \\* before: \(shown)")
    }

    @Test("The scan refuses every hidden or deleted text that the reader shows")
    func scanNeverMissesWhatTheReaderShows() {
        let words = RTFSource.skippedDestinationWords.union(RTFSource.wordsShownAfterStar)
            .union(["info", "foo", "xe", "bkmkstart", "fonttbl", "shpinst", "rsidtbl", "hlinkbase", "creatim"])
        let leads = [
            "", #"\*"#, #"\b"#, " ", "\t", "\u{0C}", "\n", "\r\n", "\n\n", #"\*"# + "\n", #"\*"# + "\r\n",
            #"\*\*"#, #"\*"# + " ", #"\b\*"#, #"\info"#, #"\v"#,
        ]
        var missed: [String] = []
        for word in words.sorted() where word != "bin" && word != "rtf" {
            for lead in leads {
                for body in Self.bodies {
                    let group = lead + #"\"# + word + " " + body.text
                    guard Self.readerShows(group) else { continue }
                    if Self.refusal(group)?.contains(body.kind) != true { missed.append(group) }
                }
            }
        }
        #expect(missed.isEmpty, "The reader shows these, and the scan lets them through: \(missed)")
    }

    @Test("Nested groups follow the group around them", arguments: [
        (#"\*\foo{\v QQ}"#, false),
        (#"\*\foo{\*\fldrslt \v QQ}"#, false),
        (#"\stylesheet{\fldrslt \v QQ}"#, false),
        (#"\fldinst{\v QQ}"#, false),
        (#"\info{\title \v QQ}"#, false),
        (#"\info{\title x}{\v QQ}"#, true),
        (#"\info{\hlinkbase \v QQ}"#, true),
        (#"\info \v QQ"#, true),
        (#"\*\info \v QQ"#, true),
        (#"\*\fldrslt{\v QQ}"#, true),
        (#"\*\fldrslt{\*\foo \v QQ}"#, false),
        (#"\*\fldrslt{\*\fldrslt \v QQ}"#, true),
        (#"\*\fldrslt{}\v QQ"#, true),
        (#"\*\foo{}\v QQ"#, false),
        (#"\*\foo\v QQ"#, false),
        (#"\*\fldrslt\v QQ"#, true),
        (#"\*\*\foo \v QQ"#, true),
        (#"\* \foo \v QQ"#, true),
        (#"\*\'41 \v QQ"#, true),
        (#"\*{\v QQ}"#, true),
    ])
    func nesting(group: String, shown: Bool) {
        #expect(Self.readerShows(group) == shown, "The reader's answer for {\(group)} changed")
        #expect((Self.refusal(group)?.contains(.hiddenText) ?? false) == shown, "The scan disagrees with the reader for {\(group)}")
    }
}
