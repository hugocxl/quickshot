import Foundation

@main
struct ScreenshotStorageTests {
    static func main() throws {
        let manager = FileManager.default
        let directory = manager.temporaryDirectory.appending(path: "SnapshotStorageTests-\(UUID().uuidString)")
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? manager.removeItem(at: directory) }

        let now = Date()
        let old = now.addingTimeInterval(-25 * 60 * 60)
        for (name, date) in [("Snapshot-expired.png", old), ("Snapshot-recent.png", now),
                             ("unrelated.png", old), ("Snapshot-note.txt", old),
                             (FormerName.filePrefix + "expired.png", old), (FormerName.filePrefix + "recent.png", now)] {
            let file = directory.appending(path: name)
            try Data("test".utf8).write(to: file)
            try manager.setAttributes([.modificationDate: date], ofItemAtPath: file.path)
        }
        let nested = directory.appending(path: "Snapshot-directory.png")
        try manager.createDirectory(at: nested, withIntermediateDirectories: true)
        try manager.setAttributes([.modificationDate: old], ofItemAtPath: nested.path)
        let link = directory.appending(path: "Snapshot-link.png")
        try manager.createSymbolicLink(at: link, withDestinationURL: directory.appending(path: "unrelated.png"))

        try ScreenshotService.cleanupTemporaryScreenshots(in: directory, now: now)
        let remaining = Set(try manager.contentsOfDirectory(atPath: directory.path))
        assert(remaining == ["Snapshot-recent.png", "unrelated.png", "Snapshot-note.txt",
                             "Snapshot-directory.png", "Snapshot-link.png", FormerName.filePrefix + "recent.png"])
        try ScreenshotService.cleanupTemporaryScreenshots(in: directory.appending(path: "missing"), now: now)
        let desktop = try ScreenshotService.outputDirectory(for: .desktop)
        assert(desktop == manager.urls(for: .desktopDirectory, in: .userDomainMask).first!)
        assert(ScreenshotService.temporaryDirectory.deletingLastPathComponent().standardizedFileURL == manager.temporaryDirectory.standardizedFileURL)

        let suite = "SnapshotStorageTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!, former = UserDefaults(suiteName: suite + "-former")!
        defer { defaults.removePersistentDomain(forName: suite); former.removePersistentDomain(forName: suite + "-former") }
        former.set("temporary", forKey: "saveDestination")
        SaveDestination.migrateFromFormerName(to: defaults, from: former)
        assert(defaults.string(forKey: "saveDestination") == "temporary")
        former.set("desktop", forKey: "saveDestination")
        SaveDestination.migrateFromFormerName(to: defaults, from: former)
        assert(defaults.string(forKey: "saveDestination") == "temporary")
        print("PASS: destination paths; settings carry over from the former name once; expired temporary PNG cleanup preserves recent files, unrelated files, directories and symlinks")
    }
}
