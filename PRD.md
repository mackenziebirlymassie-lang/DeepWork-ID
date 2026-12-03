# Pomodoro & Deep-Work Ambient Soundboard (`pomodoro-soundboard`)

**Owner:** Kenny | **Status:** Draft v1 | **Stack:** Vanilla HTML / CSS / ES6+ (`AudioContext`, zero external audio files)

## 1. Problem & Goal
- **Problem:** Most Pomodoro and focus apps require accounts, show ads, or rely on streaming `.mp3` files that fail offline and bloat APK size.
- **Goal:** A zero-bloat, 100% offline Pomodoro timer + synthesized ambient soundboard that works identically in any browser and inside an Android WebView APK (`file:///android_asset/`).

## 2. Target User
- Developers, students, and deep-work users wanting instant focus sessions + background noise offline.

## 3. Non-Goals (Out of Scope for v1)
- Cloud sync, user accounts, or external `.mp3`/`.wav` audio bundles.
- Spotify/YouTube integrations.

## 4. Core Flows & Acceptance Criteria
- [ ] **Pomodoro Timer:** Focus (`25m`), Short Break (`5m`), Long Break (`15m`) presets + custom duration; Start/Pause/Reset; synthesized chime (`AudioContext`) on phase end.
- [ ] **Ambient Soundboard (`AudioContext`):** Real-time synthesized **Brown Noise**, **Pink Noise**, **Rain**, and **Lo-Fi Drone** with independent volume sliders + master mute (unlocked cleanly on user gesture, `webkitAudioContext` fallback).
- [ ] **Session Task List & Streak:** Add/check/delete tasks for current session; persist completed focus count + daily streak in `localStorage`.
- [ ] **Edge Cases:** Timer drift handled via `Date.now()` delta (accurate even if tab/WebView throttles); safe audio resume on mobile tap.

## 5. Constraints & Metrics
- **Constraints:** Zero external dependencies, classic `<script defer>` (no ES modules for `file://` APK compatibility), Android 7.0+ WebView CSS/JS safe, inline SVG icons only.
- **Success Metric:** Launch and start a 25m focus session with Brown Noise in 2 taps, offline, under 50 KB total app size.
