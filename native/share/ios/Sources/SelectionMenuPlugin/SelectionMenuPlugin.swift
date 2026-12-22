import Capacitor
import ObjectiveC
import UIKit

// The phone's own Copy, Look Up and Share menu over a text selection
// (2026-12), the same call as Android's SelectionMenuPlugin.java. While
// the reader is open the web view's content view says it can't do any
// of the menu's actions, so the menu has nothing to show and the
// reader's own selection bar is the only one. Off, for typing, it's back.
//
//   set({ hide })
@objc(SelectionMenuPlugin)
public class SelectionMenuPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SelectionMenuPlugin"
    public let jsName = "SelectionMenu"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    private static var hide = false
    private static var swapped = false

    @objc func set(_ call: CAPPluginCall) {
        let on = call.getBool("hide") ?? false
        DispatchQueue.main.async {
            SelectionMenuPlugin.hide = on
            if on { SelectionMenuPlugin.swap() }
            call.resolve()
        }
    }

    // WKContentView is WebKit's own, so its answer is wrapped once.
    private static func swap() {
        guard !swapped, let cls = NSClassFromString("WKContentView") else { return }
        let sel = #selector(UIResponder.canPerformAction(_:withSender:))
        guard let m = class_getInstanceMethod(cls, sel) else { return }
        swapped = true
        typealias Ask = @convention(c) (AnyObject, Selector, Selector, AnyObject?) -> Bool
        let was = unsafeBitCast(method_getImplementation(m), to: Ask.self)
        let ask: @convention(block) (AnyObject, Selector, AnyObject?) -> Bool = { me, action, sender in
            if SelectionMenuPlugin.hide { return false }
            return was(me, sel, action, sender)
        }
        let imp = imp_implementationWithBlock(ask)
        if !class_addMethod(cls, sel, imp, method_getTypeEncoding(m)) { method_setImplementation(m, imp) }
    }
}
