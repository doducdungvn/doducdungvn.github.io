import Foundation

/// Pure Swift PKZIP builder (Store method + CRC-32 + UTF-8 flag 0x0800)
enum SimpleZipBuilder {
    struct Entry {
        let name: String
        let data: Data
    }

    private static let crcTable: [UInt32] = {
        (0..<256).map { i -> UInt32 in
            var c = UInt32(i)
            for _ in 0..<8 {
                c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1)
            }
            return c
        }
    }()

    static func crc32(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for b in data {
            crc = crcTable[Int((crc ^ UInt32(b)) & 0xFF)] ^ (crc >> 8)
        }
        return crc ^ 0xFFFFFFFF
    }

    private static func appendU16(_ d: inout Data, _ v: UInt16) {
        var le = v.littleEndian
        withUnsafeBytes(of: &le) { d.append(contentsOf: $0) }
    }

    private static func appendU32(_ d: inout Data, _ v: UInt32) {
        var le = v.littleEndian
        withUnsafeBytes(of: &le) { d.append(contentsOf: $0) }
    }

    static func build(_ entries: [Entry]) -> Data {
        var local = Data()
        var central = Data()
        var offset: UInt32 = 0

        for e in entries {
            let nameData = Data(e.name.utf8)
            let crc = crc32(e.data)
            let size = UInt32(e.data.count)

            // Local file header
            appendU32(&local, 0x04034B50)
            appendU16(&local, 20)
            appendU16(&local, 0x0800) // UTF-8
            appendU16(&local, 0)      // Store
            appendU16(&local, 0)
            appendU16(&local, 0)
            appendU32(&local, crc)
            appendU32(&local, size)
            appendU32(&local, size)
            appendU16(&local, UInt16(nameData.count))
            appendU16(&local, 0)
            local.append(nameData)
            local.append(e.data)

            // Central directory header
            appendU32(&central, 0x02014B50)
            appendU16(&central, 20)
            appendU16(&central, 20)
            appendU16(&central, 0x0800)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU32(&central, crc)
            appendU32(&central, size)
            appendU32(&central, size)
            appendU16(&central, UInt16(nameData.count))
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU16(&central, 0)
            appendU32(&central, 0)
            appendU32(&central, offset)
            central.append(nameData)

            offset += UInt32(30 + nameData.count) + size
        }

        var result = Data()
        result.append(local)
        result.append(central)
        appendU32(&result, 0x06054B50)
        appendU16(&result, 0)
        appendU16(&result, 0)
        appendU16(&result, UInt16(entries.count))
        appendU16(&result, UInt16(entries.count))
        appendU32(&result, UInt32(central.count))
        appendU32(&result, offset)
        appendU16(&result, 0)
        return result
    }
}
