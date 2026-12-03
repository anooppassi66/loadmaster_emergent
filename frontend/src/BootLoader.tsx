import React from "react";
import { Image, StyleSheet, View } from "react-native";

/** Shown while the app restores the session — continues the native
 *  splash exactly (same white background, same LM logo, same size) so
 *  the hand-off from launch screen to app is seamless. No spinner. */
export function BootLoader() {
  return (
    <View style={s.root} testID="boot-loader">
      <Image
        testID="boot-logo"
        source={require("../assets/images/login-logo.png")}
        style={s.logo}
        resizeMode="contain"
        fadeDuration={0}
      />
    </View>
  );
}

const s = StyleSheet.create({
  // Fixed white in both themes: must match the native splash backgroundColor.
  root: { flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  // Same as expo-splash-screen imageWidth (180) in app.json.
  logo: { width: 180, height: 180 },
});
