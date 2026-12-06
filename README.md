# Sonder
Local Markdown writing studio. Install Node 24+, npm dependencies with `npm ci`, the Rust toolchain in rust-toolchain.toml, and Xcode for Apple builds.

- Desktop development: `npm run desktop`. Offline app bundle: `npm run desktop:build`.
- iOS: `npm run ios:sync`, then open ios/App/App.xcodeproj and run the App scheme on a simulator or provisioned device.
- Chapters live under Documents/Sonder on desktop and in the app's Documents/Sonder on iOS.
