// What Waypage adds to its own builds, where a value in keel.config.json
// won't do: keel's build tools ask here (tools/app-config.js says for what).

// ---- Android (tools/android-manifest.js)
//
// - An intent filter on MainActivity for text shared from another app
//   (0.3.0): it's what puts Waypage in Chrome's share sheet. A share
//   arrives as ACTION_SEND with the link in EXTRA_TEXT, which
//   native/share's ShareTarget plugin hands to the page.
//
// - An intent filter for files (0.31.0): "Open with" (ACTION_VIEW) and
//   a file shared from another app (ACTION_SEND with EXTRA_STREAM), for
//   the kinds Waypage opens. The ShareTarget plugin copies the file into
//   the app's cache for the page to read.
//
// - The ML Kit meta-data that has Play services fetch its barcode scanner
//   when the app is installed (0.30.1, sync's setup code), so the first
//   scan doesn't wait for it. The scanner is Google's own screen, which is
//   why Waypage needs no camera permission.
//
// - The app icon's shortcuts (1.14.0), native/share's
//   res/xml/waypage_shortcuts.xml: Continue reading, Search and Save the
//   copied link, each opening the app as a widget's tap does.
//
// - Picture in picture on MainActivity (1.25.0): reading aloud goes on in
//   a small window when you go home, if Read aloud's switch allows it.
//
// - Plain http (2026-11, the Catalogs extension): a book server at home
//   (Calibre, Kavita, Komga) is usually http://192.168.x.x, which Android
//   refuses since 9 unless the app allows cleartext. Android can't allow it
//   for home addresses only, so it's allowed for all; ARCHITECTURE.md's
//   Trade-offs.
const ANDROID_ENTRIES = [
  { inside: "application", xml: '<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui"/>' },
  { inside: "activity", xml: '<meta-data android:name="android.app.shortcuts" android:resource="@xml/waypage_shortcuts" />' },
  {
    inside: "activity",
    xml: '<intent-filter>\n' +
      '                <action android:name="android.intent.action.SEND" />\n' +
      '                <category android:name="android.intent.category.DEFAULT" />\n' +
      '                <data android:mimeType="text/plain" />\n' +
      '            </intent-filter>',
  },
  {
    inside: "activity",
    xml: '<intent-filter>\n' +
      '                <action android:name="android.intent.action.VIEW" />\n' +
      '                <action android:name="android.intent.action.SEND" />\n' +
      '                <category android:name="android.intent.category.DEFAULT" />\n' +
      ["application/epub+zip", "application/pdf", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "text/markdown", "text/x-markdown", "text/plain", "text/html", "message/rfc822",
        "application/vnd.comicbook+zip", "application/x-cbz", "application/zip",
        "application/x-mobipocket-ebook", "application/vnd.amazon.ebook", "application/x-mobi8-ebook", "application/x-fictionbook+xml"]
        .map((t) => '                <data android:mimeType="' + t + '" />\n').join("") +
      '            </intent-filter>',
  },
];
const ANDROID_ATTRS = [
  { on: "activity", attr: 'android:supportsPictureInPicture="true"' },
  { on: "activity", attr: 'android:resizeableActivity="true"' },
  { on: "application", attr: 'android:usesCleartextTraffic="true"' },
];

// ---- iOS (tools/ios-project.js)
//
// The "audio" background mode is for Read aloud (0.27.0) to go on with the
// screen locked, and NSCameraUsageDescription for scanning sync's setup code
// (0.30.1): on iOS the scanner plugin opens the camera itself, and iOS closes
// an app that does that without saying why. UIFileSharingEnabled and
// LSSupportsOpeningDocumentsInPlace (0.33.0) show the app's Documents folder,
// where the library already is, in the Files app as "Waypage".
//
// 1.6.0 adds what iOS needed to catch up with Android:
// - CFBundleDocumentTypes, with UTImportedTypeDeclarations for the kinds
//   iOS doesn't know (Markdown, comic book zips; Kindle books and FB2 since
//   1.42.0), so a book, PDF or note opens in Waypage from Files, Mail or
//   another app ("Open in"); it
//   arrives as an open-URL event (ShareTargetPlugin).
// - CFBundleURLTypes for waypage:// (the share extension handing over a
//   link) and waypage-widget:// (a widget's tap).
// - The "fetch" background mode and BGTaskSchedulerPermittedIdentifiers, for
//   feeds checked with the app closed (FeedsPlugin), whose handler the
//   AppDelegate registers at launch, before any plugin has loaded.
// - ALTAppGroups, the App Group the extensions share with the app
//   (tools/ios-extensions.rb). AltStore and SideStore register it under a
//   name of their own and rewrite this list; WPGroup reads it.
//
// 1.14.0 adds the app icon's Quick Actions: UIApplicationShortcutItems
// (Continue reading, Search, Save the copied link), each a waypage-widget://
// address, and the SceneDelegate handing them to WidgetsPlugin.shortcut,
// at launch and with the app running.
//
// NSFaceIDUsageDescription: App lock's Face ID (AppLockPlugin), which iOS
// refuses without saying why it's asked for.
//
// Idempotent, and fails loudly if what it edits isn't where it expects.
const GROUP = "group.io.github.danielnoam.waypage";
const FEEDS_TASK = "io.github.danielnoam.waypage.feeds";
const arr = (items) => "<array>\n" + items.map((i) => "\t\t" + i + "\n").join("") + "\t</array>";
const str = (v) => "<string>" + v + "</string>";
// [name, its type identifiers, rank]: Alternate leaves the phone's own
// default app for a kind alone (Books for EPUB, Files for PDF).
const DOCS = [
  ["Book", ["org.idpf.epub-container"], "Alternate"],
  ["PDF", ["com.adobe.pdf"], "Alternate"],
  ["PowerPoint", ["org.openxmlformats.presentationml.presentation"], "Alternate"],
  ["Comic", ["io.github.danielnoam.waypage.cbz"], "Owner"],
  ["Kindle book", ["io.github.danielnoam.waypage.mobi"], "Alternate"],
  ["FB2 book", ["io.github.danielnoam.waypage.fb2"], "Owner"],
  ["Note", ["net.daringfireball.markdown", "public.plain-text", "public.html"], "Alternate"],
  ["Email", ["com.apple.mail.email"], "Alternate"],
];
const docType = ([name, types, rank]) => "<dict>\n"
  + "\t\t\t<key>CFBundleTypeName</key>\n\t\t\t" + str(name) + "\n"
  + "\t\t\t<key>CFBundleTypeRole</key>\n\t\t\t" + str("Viewer") + "\n"
  + "\t\t\t<key>LSHandlerRank</key>\n\t\t\t" + str(rank) + "\n"
  + "\t\t\t<key>LSItemContentTypes</key>\n\t\t\t<array>" + types.map(str).join("") + "</array>\n\t\t</dict>";
const imported = (id, desc, conforms, exts, mimes) => "<dict>\n"
  + "\t\t\t<key>UTTypeIdentifier</key>\n\t\t\t" + str(id) + "\n"
  + "\t\t\t<key>UTTypeDescription</key>\n\t\t\t" + str(desc) + "\n"
  + "\t\t\t<key>UTTypeConformsTo</key>\n\t\t\t<array>" + conforms.map(str).join("") + "</array>\n"
  + "\t\t\t<key>UTTypeTagSpecification</key>\n\t\t\t<dict><key>public.filename-extension</key><array>" + exts.map(str).join("")
  + "</array><key>public.mime-type</key><array>" + mimes.map(str).join("") + "</array></dict>\n\t\t</dict>";
const quick = ([kind, title, symbol]) => "<dict>\n"
  + "\t\t\t<key>UIApplicationShortcutItemType</key>\n\t\t\t" + str("waypage-widget://" + kind) + "\n"
  + "\t\t\t<key>UIApplicationShortcutItemTitle</key>\n\t\t\t" + str(title) + "\n"
  + "\t\t\t<key>UIApplicationShortcutItemIconSymbolName</key>\n\t\t\t" + str(symbol) + "\n\t\t</dict>";
const scheme = (name) => "<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t" + str("io.github.danielnoam." + name)
  + "\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>" + str(name) + "</array>\n\t\t</dict>";

const PLIST = [
  ["UIBackgroundModes", arr([str("audio"), str("fetch")])],
  ["BGTaskSchedulerPermittedIdentifiers", arr([str(FEEDS_TASK)])],
  ["NSCameraUsageDescription", "<string>Waypage uses the camera to read the sync setup code from your other device.</string>"],
  ["NSFaceIDUsageDescription", "<string>Waypage uses Face ID to unlock when you turn it on in App lock.</string>"],
  ["UIFileSharingEnabled", "<true/>"],
  // A book server at home over plain http (the Catalogs extension).
  ["NSAppTransportSecurity", "<dict>\n\t\t<key>NSAllowsLocalNetworking</key>\n\t\t<true/>\n\t</dict>"],
  ["NSLocalNetworkUsageDescription", "<string>Waypage reads the book catalogs you add, such as a Calibre or Kavita server at home.</string>"],
  ["LSSupportsOpeningDocumentsInPlace", "<true/>"],
  ["CFBundleDocumentTypes", arr(DOCS.map(docType))],
  ["UTImportedTypeDeclarations", arr([
    imported("io.github.danielnoam.waypage.cbz", "Comic book", ["public.zip-archive", "public.data"], ["cbz"], ["application/vnd.comicbook+zip", "application/x-cbz"]),
    imported("net.daringfireball.markdown", "Markdown", ["public.plain-text"], ["md", "markdown"], ["text/markdown", "text/x-markdown"]),
    imported("io.github.danielnoam.waypage.mobi", "Kindle book", ["public.data"], ["mobi", "azw", "azw3", "prc"], ["application/x-mobipocket-ebook", "application/vnd.amazon.ebook"]),
    imported("io.github.danielnoam.waypage.fb2", "FB2 book", ["public.xml"], ["fb2"], ["application/x-fictionbook+xml"]),
  ])],
  ["CFBundleURLTypes", arr([scheme("waypage"), scheme("waypage-widget")])],
  ["ALTAppGroups", arr([str(GROUP)])],
  ["UIApplicationShortcutItems", arr([["reading", "Continue reading", "book"], ["search", "Search", "magnifyingglass"],
    ["paste", "Save the copied link", "doc.on.clipboard"]].map(quick))],
];

// The feed check's background task has to be registered before the app
// finishes launching (FeedsPlugin.registerBackground).
function patchAppDelegate(src) {
  if (src.includes("FeedsPlugin.registerBackground()")) return src;
  const launch = /(func application\(_ application: UIApplication, didFinishLaunchingWithOptions[^{]*\{\n)/;
  if (!launch.test(src) || !/^import Capacitor$/m.test(src)) throw new Error("AppDelegate.swift has no didFinishLaunchingWithOptions to add to");
  return src
    .replace(/^import Capacitor$/m, "import Capacitor\nimport WaypageShare")
    .replace(launch, "$1        FeedsPlugin.registerBackground()\n");
}

// The Quick Actions (1.14.0): one that launched the app comes with the
// scene's connection, one with the app running through the scene.
function patchSceneDelegate(src) {
  if (src.includes("WidgetsPlugin.shortcut(")) return src;
  const connect = /^([ \t]*)SceneDelegateProxy\.shared\.scene\(scene, willConnectTo: session, options: connectionOptions\)\n/m;
  const end = /\n\}\s*$/;
  if (!connect.test(src) || !end.test(src) || !/^import Capacitor$/m.test(src)) throw new Error("SceneDelegate.swift isn't the template tools/ios-project.js expects");
  return src
    .replace(/^import Capacitor$/m, "import Capacitor\nimport WaypageShare")
    .replace(connect, (m, sp) => m + sp + "WidgetsPlugin.shortcut(connectionOptions.shortcutItem, launching: true)\n")
    .replace(end, "\n\n    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {\n"
      + "        completionHandler(WidgetsPlugin.shortcut(shortcutItem))\n    }\n}\n");
}

module.exports = {
  android: { entries: ANDROID_ENTRIES, attrs: ANDROID_ATTRS },
  ios: {
    plist: PLIST,
    // Google's ML Kit, which the setup code's scanner is built on, needs 15.5.
    minIos: "15.5",
    files: { "App/AppDelegate.swift": patchAppDelegate, "App/SceneDelegate.swift": patchSceneDelegate },
  },
  patchAppDelegate,
  patchSceneDelegate,
};
