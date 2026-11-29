// Makes the generated Android project's APK smaller.
//
//   node tools/android-size.js
//
// - Native libraries compressed (useLegacyPackaging). Uncompressed, they
//   were 114 of 1.72.0's 125 MB. Android unpacks the phone's own ones on
//   install, so the space used on the phone stays about the same; the
//   download is what shrinks.
//
// - ML Kit's barcode library from Play services, not bundled.
//   @capacitor-mlkit/barcode-scanning pulls in the bundled one (5 MB per
//   CPU type), but Waypage only calls scan(), Google's code scanner, which
//   is in Play services anyway. Same classes, so the plugin doesn't change.
//
// Idempotent, and fails loudly if build.gradle can't be found.
const fs = require("fs");
const path = require("path");

const MARK = "// tools/android-size.js";
const BLOCK = `
${MARK}
android {
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}
configurations.configureEach {
    resolutionStrategy.dependencySubstitution {
        substitute module("com.google.mlkit:barcode-scanning") using module("com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1")
    }
}
`;

function apply(src) {
  return src.includes(MARK) ? src : src.replace(/\s*$/, "\n") + BLOCK;
}

if (require.main === module) {
  const gradle = path.resolve(__dirname, "..", "android", "app", "build.gradle");
  if (!fs.existsSync(gradle)) throw new Error("no " + gradle + ": run npx cap add android first");
  fs.writeFileSync(gradle, apply(fs.readFileSync(gradle, "utf8")));
  console.log("android: native libraries compressed, barcode library from Play services");
}
module.exports = { apply, MARK };
