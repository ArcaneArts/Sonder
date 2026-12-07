import Capacitor
import QuickLook
import SwiftUI
import UniformTypeIdentifiers
import UserNotifications

public struct CapacitorView: UIViewControllerRepresentable {
  public func makeUIViewController(context: Context) -> CAPBridgeViewController { StudioBridge() }
  public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

private final class StudioBridge: CAPBridgeViewController {
  override func capacitorDidLoad() {
    bridge?.registerPluginInstance(ProjectFiles())
    for name in [
      UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardWillHideNotification,
    ] {
      NotificationCenter.default.addObserver(
        self, selector: #selector(keyboard(_:)), name: name, object: nil)
    }
  }
  // WKWebView keeps its visual viewport full height under the software keyboard, so tell the page
  // where the keyboard starts, in the web view's own coordinates.
  @objc private func keyboard(_ note: Notification) {
    guard let web = webView else { return }
    var top = "null"
    if note.name != UIResponder.keyboardWillHideNotification,
      let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
      let window = web.window
    {
      let keyboard = web.convert(window.convert(frame, from: window.screen.coordinateSpace), from: nil)
      if keyboard.minY < web.bounds.maxY { top = String(Double(max(0, keyboard.minY))) }
    }
    web.evaluateJavaScript(
      "window.sonderKeyboardTop = \(top); window.dispatchEvent(new Event('sonder-keyboard'))")
  }
}

@objc(ProjectFiles)
private final class ProjectFiles: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate,
  QLPreviewControllerDataSource
{
  let identifier = "ProjectFiles"
  let jsName = "ProjectFiles"
  let pluginMethods = ["pick", "perform", "signal", "share"].compactMap {
    CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
  }
  private var picking: CAPPluginCall?
  private var preview: URL?
  private let queue = DispatchQueue(label: "art.arcanearts.sonder.files")

  @objc func pick(_ call: CAPPluginCall) {
    DispatchQueue.main.async {
      self.picking = call
      let imports = call.getString("destination") != nil
      let picker = UIDocumentPickerViewController(
        forOpeningContentTypes: imports ? [.item] : [.folder], asCopy: imports)
      picker.allowsMultipleSelection = imports
      picker.delegate = self
      self.bridge?.viewController?.present(picker, animated: true)
    }
  }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    picking?.resolve()
    picking = nil
  }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL])
  {
    defer { picking = nil }
    guard let url = urls.first else {
      picking?.resolve()
      return
    }
    if let destination = picking?.getString("destination") {
      do {
        let parts = destination.components(separatedBy: "/")
        guard let first = parts.first, !parts.contains("..") else {
          throw CocoaError(.fileWriteInvalidFileName)
        }
        let base = try root(first)
        let access = base.startAccessingSecurityScopedResource()
        defer { if access { base.stopAccessingSecurityScopedResource() } }
        let folder = parts.dropFirst().reduce(base) { $0.appendingPathComponent($1) }
        for file in urls {
          try FileManager.default.copyItem(
            at: file, to: folder.appendingPathComponent(file.lastPathComponent))
        }
        picking?.resolve()
      } catch { picking?.reject(error.localizedDescription) }
      return
    }
    let local = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("Sonder").standardizedFileURL.path
    if url.standardizedFileURL.path.hasPrefix(local + "/") {
      let relative = String(url.standardizedFileURL.path.dropFirst(local.count + 1))
      picking?.resolve(["path": "Sonder/" + relative, "name": url.lastPathComponent])
      return
    }
    let access = url.startAccessingSecurityScopedResource()
    defer { if access { url.stopAccessingSecurityScopedResource() } }
    do {
      let bookmark = try url.bookmarkData(
        options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
      let known =
        UserDefaults.standard.dictionary(forKey: "chosenFolders") as? [String: String] ?? [:]
      let key = known[url.standardizedFileURL.path] ?? UUID().uuidString
      var updated = known
      updated[url.standardizedFileURL.path] = key
      UserDefaults.standard.set(updated, forKey: "chosenFolders")
      UserDefaults.standard.set(bookmark, forKey: "folder." + key)
      picking?.resolve(["path": "@" + key, "name": url.lastPathComponent])
    } catch { picking?.reject(error.localizedDescription) }
  }
  private func root(_ name: String) throws -> URL {
    if name == "Sonder" {
      return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Sonder")
    }
    guard name.hasPrefix("@"),
      let data = UserDefaults.standard.data(forKey: "folder." + name.dropFirst())
    else { throw CocoaError(.fileReadNoPermission) }
    var stale = false
    return try URL(
      resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
  }
  // Sprint feedback that stays on the device: a success haptic and a local end-of-sprint notice.
  @objc func signal(_ call: CAPPluginCall) {
    let id = call.getString("id") ?? "sprint"
    switch call.getString("kind") {
    case "haptic":
      DispatchQueue.main.async {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        call.resolve()
      }
    case "schedule":
      let center = UNUserNotificationCenter.current()
      center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
        guard granted else {
          call.resolve(["scheduled": false])
          return
        }
        let content = UNMutableNotificationContent()
        content.title = call.getString("title") ?? "Sonder"
        content.body = call.getString("body") ?? ""
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(
          timeInterval: max(1, call.getDouble("seconds") ?? 1), repeats: false)
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) {
          error in
          if let error { call.reject(error.localizedDescription) } else {
            call.resolve(["scheduled": true])
          }
        }
      }
    case "cancel":
      UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
      call.resolve()
    default: call.reject("Unknown signal")
    }
  }
  // Exports go through the share sheet, which includes Save to Files, AirDrop and Mail.
  @objc func share(_ call: CAPPluginCall) {
    guard let name = call.getString("name"), !name.contains("/"), !name.hasPrefix("."),
      let data = Data(base64Encoded: call.getString("data") ?? "")
    else {
      call.reject("The export arrived without its file.")
      return
    }
    let folder = FileManager.default.temporaryDirectory
      .appendingPathComponent("Exports").appendingPathComponent(UUID().uuidString)
    let file = folder.appendingPathComponent(name)
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try data.write(to: file, options: .atomic)
    } catch {
      call.reject(error.localizedDescription)
      return
    }
    DispatchQueue.main.async {
      guard let host = self.bridge?.viewController else {
        call.reject("Sonder couldn't show the share sheet.")
        return
      }
      let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
      if let popover = sheet.popoverPresentationController {
        popover.sourceView = host.view
        popover.sourceRect = CGRect(
          x: host.view.bounds.midX, y: host.view.bounds.maxY - 60, width: 1, height: 1)
        popover.permittedArrowDirections = []
      }
      sheet.completionWithItemsHandler = { activity, completed, _, error in
        // Backing out of one destination keeps the sheet open, so wait for a finish or a close.
        if activity != nil && !completed && error == nil { return }
        try? FileManager.default.removeItem(at: folder)
        if let error { call.reject(error.localizedDescription) } else {
          call.resolve(["saved": completed, "activity": activity?.rawValue ?? ""])
        }
      }
      host.present(sheet, animated: true)
    }
  }
  @objc func perform(_ call: CAPPluginCall) {
    queue.async {
      do {
        let parts = (call.getString("path") ?? "").components(separatedBy: "/")
        guard let first = parts.first, !parts.contains(".."), !parts.contains(".") else {
          throw CocoaError(.fileReadInvalidFileName)
        }
        let base = try self.root(first)
        let access = base.startAccessingSecurityScopedResource()
        defer { if access { base.stopAccessingSecurityScopedResource() } }
        let url = parts.dropFirst().reduce(base) { $0.appendingPathComponent($1) }
        let manager = FileManager.default
        switch call.getString("op") {
        case "mkdir": try manager.createDirectory(at: url, withIntermediateDirectories: true)
        case "read":
          call.resolve(["data": try String(contentsOf: url, encoding: .utf8)])
          return
        case "list":
          let items = try manager.contentsOfDirectory(
            at: url, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey])
          let rows: [[String: Any]] = try items.compactMap {
            let v = try $0.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
            if v.isSymbolicLink == true { return nil }
            return ["name": $0.lastPathComponent, "folder": v.isDirectory == true]
          }
          call.resolve(["rows": rows])
          return
        case "save":
          var coordinationError: NSError?
          var writeError: Error?
          var saved = false
          NSFileCoordinator().coordinate(
            writingItemAt: url, options: .forReplacing, error: &coordinationError
          ) { target in
            do {
              let current = try String(contentsOf: target, encoding: .utf8)
              let body = call.getString("data") ?? ""
              if current == body {
                saved = true
                return
              }
              guard current == call.getString("base") else { return }
              try body.write(to: target, atomically: true, encoding: .utf8)
              saved = true
            } catch let error as NSError
              where error.domain == NSCocoaErrorDomain && error.code == NSFileReadNoSuchFileError
            {
              saved = false
            } catch { writeError = error }
          }
          if let error = coordinationError ?? (writeError as NSError?) { throw error }
          call.resolve(["saved": saved])
          return
        case "write":
          try (call.getString("data") ?? "").write(to: url, atomically: true, encoding: .utf8)
        case "move":
          let dest = (call.getString("to") ?? "").components(separatedBy: "/")
          guard dest.first == first, !dest.contains("..") else {
            throw CocoaError(.fileWriteNoPermission)
          }
          try manager.moveItem(
            at: url, to: dest.dropFirst().reduce(base) { $0.appendingPathComponent($1) })
        case "preview":
          let temp = manager.temporaryDirectory.appendingPathComponent(UUID().uuidString)
          try manager.createDirectory(at: temp, withIntermediateDirectories: true)
          let copy = temp.appendingPathComponent(url.lastPathComponent)
          try manager.copyItem(at: url, to: copy)
          DispatchQueue.main.async {
            self.preview = copy
            let viewer = QLPreviewController()
            viewer.dataSource = self
            self.bridge?.viewController?.present(viewer, animated: true)
          }
        default: throw CocoaError(.featureUnsupported)
        }
        call.resolve()
      } catch { call.reject(error.localizedDescription) }
    }
  }
  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { preview == nil ? 0 : 1 }
  func previewController(_ controller: QLPreviewController, previewItemAt index: Int)
    -> QLPreviewItem
  { preview! as NSURL }
}
