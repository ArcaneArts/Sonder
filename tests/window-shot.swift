// Captures the on-screen window that belongs to a process: swift window-shot.swift <pid> <png>
import CoreGraphics
import Foundation

let pid = Int32(CommandLine.arguments[1])!
let out = CommandLine.arguments[2]
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
guard
  let window = windows.first(where: {
    ($0[kCGWindowOwnerPID as String] as? Int32) == pid && ($0[kCGWindowLayer as String] as? Int) == 0
  }), let id = window[kCGWindowNumber as String] as? Int
else {
  FileHandle.standardError.write("No window for \(pid)\n".data(using: .utf8)!)
  exit(1)
}
let task = Process()
task.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
task.arguments = ["-x", "-o", "-l\(id)", out]
try task.run()
task.waitUntilExit()
exit(task.terminationStatus)
