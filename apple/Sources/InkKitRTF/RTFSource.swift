import Foundation

/// Checks RTF source before the system reads it.
///
/// The system RTF reader drops several kinds of content without reporting it: pictures and
/// embedded objects (`\pict`, `\object`, `\NeXTGraphic`, `\bin`), shapes and text boxes, headers,
/// footers, footnotes, comments and equations. It shows hidden text (`\v`) and Word's tracked
/// deletions (`\deleted`) as ordinary text, except inside a destination it skips, where Word
/// writes hidden formatting that never reaches the text. It also stops at the first closing brace
/// that ends the document, so text after an unbalanced `}` disappears. The scan finds these in
/// the source, so the conversion can refuse them.
///
/// A group is a skipped destination only when its first token after `{` is
/// - a word in ``skippedDestinationWords``, such as `\stylesheet` or `\fldinst`, or
/// - `\*` followed directly by a word that is not in ``wordsShownAfterStar``.
///
/// Line breaks (CR and LF) before the first token, and between `\*` and its word, do not count as
/// tokens. A space, a tab, another control word or text does, so `{\b\*\foo \v x}` and
/// `{ \*\foo \v x}` are ordinary groups. Everything nested in a skipped destination is skipped
/// too, and a group nested in a shown one is not. `\info` is not a skipped destination: its
/// `\title`, `\author` and similar child groups are, and hidden text directly in it is shown.
/// The tests run the reader on every word in both lists, so a word the reader treats differently
/// fails them.
enum RTFSource {
    struct Findings {
        /// Where `{\rtf` starts, after any leading whitespace, which the system reader refuses.
        var start = 0
        var unsupported: Set<RTFConversionError.UnsupportedContent> = []
    }

    private static let attachmentWords: Set<String> = [
        "pict", "object", "objdata", "NeXTGraphic", "shp", "shpgrp", "shppict", "do",
    ]
    private static let headerFooterWords: Set<String> = [
        "header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr", "footerf",
    ]
    private static let mergedCellWords: Set<String> = ["clmgf", "clmrg", "clvmgf", "clvmrg"]
    /// Word's equation groups. `\mmathPr`, the document's equation settings, holds no equation.
    private static let equationWords: Set<String> = ["mmath", "moMath", "moMathPara"]
    private static let nestedTableWords: Set<String> = ["nestcell", "nestrow", "nesttableprops"]
    /// Words that make their group a destination the reader skips when one is the first token
    /// of the group, with or without `\*` before it.
    static let skippedDestinationWords: Set<String> = [
        "stylesheet", "fldinst", "listtable", "listoverridetable", "listtext", "pntext",
        "title", "subject", "author", "manager", "company", "operator", "category", "keywords",
        "comment", "doccomm",
    ]
    /// Words the reader handles itself. `\*` before one does not make its group a skipped
    /// destination, because the reader shows its text. The reader skips `\*` before any other
    /// word. The list holds every word of up to four letters, and the longer control words of the
    /// RTF specification and of Cocoa's RTF extensions, that the reader showed when probed. A
    /// longer word that is in none of these is assumed unknown to the reader.
    static let wordsShownAfterStar: Set<String> = Set(
        """
        ab absh absw acf additive adn aenddoc aendnotes aexpnd af afs aftnbj aftnrestart aftnrstcont
        aftnstart ai alang alt ansi ansicpg ascaps astrike attachment aul auld aulnone aulw aup b
        bgbdiag bgcross bgdcross bgdkbdiag bgdkcross bgdkdcross bgdkfdiag bgdkhoriz bgdkvert bgfdiag
        bghoriz bgvert binfsxn binsxn bkmkcolf bkmkcoll blue box brdrb brdrbar brdrbtw brdrcf brdrdash
        brdrdb brdrdot brdrhair brdrl brdrnil brdrr brdrs brdrsh brdrt brdrth brdrw brsp bullet bxe c
        caps cb cbpat cchs cell cellx cf cfpat chatn chdate chdpa chdpl chftn chftnsep chftnsepc chpgn
        chtime clbrdrb clbrdrl clbrdrr clbrdrt clcbpat clcfpat clftsWidth clmgf clmrg clpadb clpadl
        clpadr clpadt clshdng clvertalb clvertalc clvertalt clvmgf clvmrg clwWidth cocoaplatform
        cocoartf cocoatextscaling colno cols colsr colsx column colw cpg cs ctrl deff deflang deftab
        deleted dfrmtxtx dfrmtxty dibitmap dn dobxcolumn dobxmargin dobymargin dobypage dolock dpaendhol
        dpaendl dpaendsol dpaendw dparc dparcflipx dparcflipy dpastarthol dpastartl dpastartsol
        dpastartw dpcallout dpcoa dpcoaccent dpcobestfit dpcoborder dpcodabs dpcodbottom dpcodcenter
        dpcodtop dpcolength dpcominusx dpcominusy dpcooffset dpcosmarta dpcotdouble dpcotright
        dpcotsingle dpcottriple dpcount dpellipse dpendgroup dpfillbgcb dpfillbgcg dpfillbgcr
        dpfillbggray dpfillbgpal dpfillfgcb dpfillfgcg dpfillfgcr dpfillfggray dpfillfgpal dpfillpat
        dpgroup dpline dplinecob dplinecog dplinecor dplinedado dplinedadodo dplinedash dplinedot
        dplinegray dplinehollow dplinepal dplinesolid dplinew dppolycount dppolygon dppolyline dpptx
        dppty dprect dproundr dpshadow dpshadx dpshady dptxbx dptxbxmar dptxbxtext dpx dpxsize dpy
        dpysize dropcapli dropcapt ds dxfrtext dy edmins embo emdash emspace endash enddoc endnhere
        endnotes enspace expansion expnd expndtw f facingp fbidi fcharset fdecor fet fi fid field fldalt
        flddirty fldedit fldlock fldpriv fldrslt fmodern fn fnil footery formshade fprq froman fs
        fscript fswiss ftech ftnbj ftnil ftnnalc ftnnar ftnnauc ftnnchi ftnnrlc ftnnruc ftnrestart
        ftnrstcont ftnrstpg ftnstart ftntj gaph gray green gutter guttersxn headery height hr hyphauto
        hyphcaps hyphconsec hyphhotz hyphpar i id ilvl impr info intbl irow itap ixe keep keepn kerning
        landscape lang lastrow ldblquote level levelfollow levelindent leveljc leveljcn levelnfc
        levelnfcn levelnumbers levelspace levelstartat leveltext li line linebetcol linecont linemod
        lineppage linerestart linestart linex list listhybrid listid listlevel listname listoverride
        listoverridecount listsimple listtemplateid lndscpsxn lquote ls ltrch ltrdoc ltrmark ltrpar
        ltrrow ltrsect mac macpict margb margbsxn margl marglsxn margmirror margr margrsxn margt
        margtsxn min mo nestcell nestrow nesttableprops nocolbal noextrasprl nofchars nofpages nofwords
        noline nosupersub nowidctlpar nowrap objalign objautlink objcropb objcropl objcropr objcropt
        objemb objh objicemb objlink objpub objscalex objscaley objsetsize objsub objtime objtransy objw
        obliqueness outl page pagebb paperh paperw par pard pc pca pghsxn pgncont pgndec pgnhnsc pgnhnsh
        pgnhnsm pgnhnsn pgnlcltr pgnlcrm pgnrestart pgnstart pgnucltr pgnucrm pgnx pgny pgwsxn phcol
        phmrg phpg picbpp piccropb piccropl piccropr piccropt pich pichgoal picscaled picscalex
        picscaley picw picwgoal plain pmmetafile pnacross pnb pncaps pncard pncf pndec pnf pnfs pnhang
        pni pnindent pnlcltr pnlcrm pnlvl pnlvlblt pnlvlbody pnlvlcont pnnumonce pnord pnordt pnprev
        pnqc pnql pnqr pnrestart pnscaps pnsp pnstart pnstrike pnucltr pnul pnuld pnuldb pnulnone pnulw
        posx posxc posxi posxl posxo posxr posy posyb posyc posyil posyt psz pvmrg pvpara pvpg qc qj ql
        qr rdblquote red revauth revdttm revised ri row rquote rsltbmp rsltmerge rsltpict rsltrtf
        rslttxt rtf rtlch rtldoc rtlmark rtlpar rtlrow rtlsect s sa sb sbasedon sbkcol sbkeven sbknone
        sbkodd sbkpage sbys scaps sec sect sectd sectnum shad shading shady shift sl slmult sn snext
        softcol softline softpage stextflow strike strikec strikestyle strokec strokewidth sub super sv
        tab tb tcf tcl titlepg tldot tleq tlhyph tlth tlul tqc tqdec tql tqr trbrdrb trbrdrh trbrdrl
        trbrdrr trbrdrt trbrdrv trftsWidth trgaph trhdr trkeep trleft trowd trqc trql trqr trrh trwWidth
        tx u U uc ul ulc uld uldash uldashd uldashdd uldb ulhwave ulnone ulth ulthd ulthdash ulthdashd
        ulthdashdd ulthldash ululdbwave ulw ulwave up v vern vertalb vertalc vertalj vertalt viewkind
        viewscale viewzk wbitmap wbmbitspixel widowctrl width wmetafile xef yr zwj zwnj
        """.split(whereSeparator: \.isWhitespace).map(String.init))
    private static let tableWords: Set<String> = ["trowd", "intbl", "cell", "row", "itap"]

    /// Throws ``RTFConversionError/notRTF`` or ``RTFConversionError/unreadable``, and reports
    /// the unsupported content it finds.
    static func scan(_ data: Data) throws(RTFConversionError) -> Findings {
        let result: Result<Findings, RTFConversionError> = data.withUnsafeBytes { raw in
            let bytes = raw.bindMemory(to: UInt8.self)
            return scan(bytes)
        }
        return try result.get()
    }

    private static func isSpace(_ byte: UInt8) -> Bool {
        byte == 0x20 || byte == 0x09 || byte == 0x0A || byte == 0x0D || byte == 0x0C
    }

    private static func isLetter(_ byte: UInt8) -> Bool {
        (byte >= 0x41 && byte <= 0x5A) || (byte >= 0x61 && byte <= 0x7A)
    }

    private static func isDigit(_ byte: UInt8) -> Bool {
        byte >= 0x30 && byte <= 0x39
    }

    private static func scan(_ bytes: UnsafeBufferPointer<UInt8>) -> Result<Findings, RTFConversionError> {
        var index = 0
        let count = bytes.count
        while index < count, isSpace(bytes[index]) { index += 1 }
        let signature: [UInt8] = Array("{\\rtf".utf8)
        guard count - index >= signature.count,
              signature.indices.allSatisfy({ bytes[index + $0] == signature[$0] })
        else { return .failure(.notRTF) }

        var findings = Findings(start: index)
        var depth = 0
        // One entry per open group: whether it, or a group around it, is a skipped destination.
        var skipped: [Bool] = []
        // Whether the next token is the first of its group, and whether it follows a leading `\*`.
        var atGroupStart = false
        var afterStar = false
        var closed = false
        while index < count {
            let byte = bytes[index]
            switch byte {
            case UInt8(ascii: "{"):
                depth += 1
                skipped.append(skipped.last ?? false)
                atGroupStart = true
                afterStar = false
                index += 1
            case UInt8(ascii: "}"):
                depth -= 1
                _ = skipped.popLast()
                atGroupStart = false
                afterStar = false
                index += 1
                if depth == 0 {
                    closed = true
                }
            case 0x0A, 0x0D:
                // The reader ignores line breaks, so they never end a group's first token.
                index += 1
            case UInt8(ascii: "\\"):
                index += 1
                guard index < count else { break }
                guard isLetter(bytes[index]) else {
                    // A control symbol such as \\, \{, \} or \'hh: skip the symbol character.
                    afterStar = atGroupStart && !afterStar && bytes[index] == UInt8(ascii: "*")
                    atGroupStart = afterStar
                    index += 1
                    continue
                }
                let wordStart = index
                while index < count, isLetter(bytes[index]) { index += 1 }
                let word = String(decoding: UnsafeBufferPointer(rebasing: bytes[wordStart..<index]), as: UTF8.self)
                var negative = false
                if index < count, bytes[index] == UInt8(ascii: "-") {
                    negative = true
                    index += 1
                }
                var parameter: Int?
                while index < count, isDigit(bytes[index]) {
                    let digit = Int(bytes[index] - 0x30)
                    parameter = min((parameter ?? 0) * 10 + digit, Int(Int32.max))
                    index += 1
                }
                if negative, let value = parameter { parameter = -value }
                if index < count, bytes[index] == 0x20 { index += 1 }
                let startsGroup = atGroupStart
                let followsStar = afterStar
                atGroupStart = false
                afterStar = false
                if word == "bin", let length = parameter, length > 0 {
                    // Binary data only carries pictures and objects. The system reader does not
                    // skip it inside an ignored group, so braces in it would cut the text short.
                    findings.unsupported.insert(.attachment)
                    index = min(count, index + length)
                    continue
                }
                if startsGroup, !skipped.isEmpty,
                   followsStar ? !wordsShownAfterStar.contains(word) : skippedDestinationWords.contains(word) {
                    skipped[skipped.count - 1] = true
                }
                record(word, parameter: parameter, inSkippedDestination: skipped.last ?? false, in: &findings)
            default:
                atGroupStart = false
                afterStar = false
                index += 1
            }
            if closed { break }
            if depth < 0 { return .failure(.unreadable) }
        }
        guard closed else { return .failure(.unreadable) }
        // The reader ignores everything after the closing brace of the document, so anything
        // other than whitespace or padding there would be lost.
        while index < count {
            let byte = bytes[index]
            guard isSpace(byte) || byte == 0 else { return .failure(.unreadable) }
            index += 1
        }
        return .success(findings)
    }

    private static func record(
        _ word: String, parameter: Int?, inSkippedDestination: Bool, in findings: inout Findings
    ) {
        if attachmentWords.contains(word) {
            findings.unsupported.insert(.attachment)
        } else if headerFooterWords.contains(word) {
            findings.unsupported.insert(.headerOrFooter)
        } else if word == "footnote" {
            findings.unsupported.insert(.footnote)
        } else if word == "annotation" {
            findings.unsupported.insert(.comment)
        } else if equationWords.contains(word) {
            findings.unsupported.insert(.equation)
        } else if mergedCellWords.contains(word) {
            findings.unsupported.insert(.mergedTableCells)
        } else if word == "v", (parameter ?? 1) != 0, !inSkippedDestination {
            findings.unsupported.insert(.hiddenText)
        } else if word == "deleted", (parameter ?? 1) != 0, !inSkippedDestination {
            findings.unsupported.insert(.trackedChanges)
        } else if nestedTableWords.contains(word) || (word == "itap" && (parameter ?? 1) > 1) {
            findings.unsupported.insert(.nestedTable)
        }
        #if !canImport(AppKit)
        if tableWords.contains(word), word != "itap" || (parameter ?? 1) > 0 {
            findings.unsupported.insert(.table)
        }
        #endif
    }
}
