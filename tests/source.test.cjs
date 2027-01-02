// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  html,
  sharedSource,
  storySource,
  actionSource,
  appSource,
  tutorialSource,
} = require("./helpers/game.cjs");
test("Audio module exposes gameplay API", () => {
  const audioPath = path.join(__dirname, "../assets/audio/gutterbones-audio.js");
  assert.ok(fs.existsSync(audioPath), "gutterbones-audio.js");
  assert.match(html, /assets\/audio\/gutterbones-audio\.js/);
  const audioSource = fs.readFileSync(audioPath, "utf8");
  for (const fn of [
    "init",
    "clatter",
    "stinger",
    "chainStep",
    "categoryStinger",
    "retrigger",
    "payout",
    "bossSting",
    "bust",
    "paper",
    "playTone",
    "setMuted",
    "setVolume",
  ]) {
    assert.match(audioSource, new RegExp(`${fn}\\(`));
  }
  assert.match(appSource, /window\.GutterbonesAudio/);
  assert.match(appSource, /gutterbones1977:settings:v1/);
});

test("Bootstrap selects production React and gates dev tools on public hosts", () => {
  assert.match(html, /window\.__GUTTERBONES_DEV__/);
  assert.match(html, /react\.production\.min\.js/);
  assert.match(html, /react-dom\.production\.min\.js/);
  assert.match(html, /react\.development\.js/);
  assert.match(appSource, /IS_DEV_BUILD/);
  assert.match(appSource, /__GUTTERBONES_DEV__/);
  assert.match(html, /__GUTTERBONES_BRANDING__/);
});

test("Shared inline rules and onboarding precede the app without extra requests", () => {
  const rulesIdx = html.indexOf('<script id="gutterbones-rules">');
  const onboardingIdx = html.indexOf('<script id="gutterbones-onboarding">');
  const tutorialIdx = html.indexOf('<script id="gutterbones-tutorial">');
  const replayIdx = html.indexOf('<script id="gutterbones-replay">');
  const storyIdx = html.indexOf('<script id="gutterbones-story">');
  const routesIdx = html.indexOf('<script id="gutterbones-routes">');
  const gambleIdx = html.indexOf('<script id="gutterbones-gamble">');
  const appIdx = html.indexOf('<script type="text/babel">');
  assert.ok(
    rulesIdx >= 0 &&
      onboardingIdx > rulesIdx &&
      tutorialIdx > onboardingIdx &&
      replayIdx > tutorialIdx &&
      storyIdx > replayIdx &&
      routesIdx > storyIdx &&
      gambleIdx > routesIdx &&
      appIdx > gambleIdx,
  );
  assert.match(appSource, /GutterbonesRoutes\.projectNextRound/);
  assert.match(appSource, /GutterbonesGamble\.resolveFlip/);
  assert.match(appSource, /RouteChoiceCard/);
  assert.match(appSource, /StoryPanelOverlay/);
  assert.match(appSource, /playStoryBeat/);
  for (const panel of [
    "assets/panels/witness/prologue.png",
    "assets/panels/witness/r2.png",
    "assets/panels/witness/bust.png",
    "assets/panels/witness/victory.png",
  ]) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", panel)), panel);
  }
  assert.match(appSource, /GutterbonesOnboarding/);
  assert.match(appSource, /CategoryUnlockFooter/);
  const stepMatches = appSource.match(/ONBOARDING_STEPS\s*=\s*\[/);
  assert.ok(stepMatches);
  const stepsBlock = appSource.slice(appSource.indexOf("ONBOARDING_STEPS"));
  const stepCount = (stepsBlock.match(/title:\s*'/g) || []).length;
  assert.ok(stepCount >= 7, `expected >= 7 onboarding steps, got ${stepCount}`);
  assert.match(appSource, /LockedPayoutRow/);
  assert.match(
    actionSource("calculateScore"),
    /GutterbonesRules.calculateScore/,
  );
  assert.doesNotMatch(sharedSource, /localStorage|setTimeout|document\./);
});
test("Phase 5 roster portraits wired and on disk", () => {
  for (const asset of [
    "assets/personas/card-counter.png",
    "assets/art/bosses/bouncer.webp",
    "assets/art/bosses/crooked-cop.webp",
  ]) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", asset)), asset);
  }
  assert.match(appSource, /card-counter\.(png|webp)/);
  assert.match(appSource, /art\/bosses\/bouncer\.webp/);
  assert.match(appSource, /art\/bosses\/crooked-cop\.webp/);
});

test("Dice face PNG art wired", () => {
  assert.match(appSource, /DICE_ART/);
  assert.match(appSource, /assets\/art\/dice\/die-1\.webp/);
  for (const face of ["die-1", "die-2", "die-3", "die-4", "die-5", "die-6", "die-blank", "die-held"]) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", "assets/dice", `${face}.png`)), face);
  }
});

test("Phase 6d input UX hooks present", () => {
  assert.match(appSource, /rollLockRef/);
  assert.match(appSource, /pendingPayoutRef/);
  assert.match(appSource, /seenHelpDossier/);
  assert.match(appSource, /CATEGORY_RULE_TOOLTIPS/);
  assert.match(sharedSource, /reason: invalidReason/);
});

test("Live playtest polish hooks (Oct 2026)", () => {
  assert.match(appSource, /openingStashGrant:\s*25/);
  assert.match(appSource, /SCORE_OVERLAY_LIFETIME_MS\s*=\s*2600/);
  assert.match(html, /id="gutterbones-presentation"/);
  assert.match(appSource, /GutterbonesPresentation/);
  assert.match(appSource, /ToastStack/);
  assert.match(appSource, /pacing:\s*'normal'/);
  assert.match(appSource, /getScoreOverlayLifetimeMs/);
  assert.match(appSource, /overlayTailMs/);
  assert.match(appSource, /applyDevSynergyDemoDice/);
  assert.match(appSource, /applyDevMultiChainDemoDice/);
  assert.match(appSource, /overlayPerChainStepMs/);
  assert.match(appSource, /categoryPreviewSlotActive/);
  assert.match(appSource, /pathPickEffects/);
  assert.match(appSource, /SYNERGY_HINTS/);
  assert.match(appSource, /carveAdjacencyProfile/);
  assert.match(appSource, /SIDE BET \$|best \$\{bestPreviewHeat\}/);
  assert.match(appSource, /pendingUnlockMessageRef/);
  assert.ok(fs.existsSync(path.join(__dirname, "..", "favicon.ico")), "favicon.ico");
});

test("No-scroll layout shell (Oct 2026)", () => {
  assert.match(html, /html,\s*body[\s\S]*overflow:\s*hidden/);
  assert.match(appSource, /gb-app-shell/);
  assert.match(appSource, /gb-screen/);
  assert.match(appSource, /gb-panel-scroll/);
  assert.match(appSource, /layoutAudit/);
  assert.match(appSource, /gb-play-dock/);
});

test("Release prep — title, settings, analytics, manifest (Oct 2026)", () => {
  assert.match(html, /coldforge\.goatcounter\.com\/count/);
  assert.match(html, /gutterbonesTrack/);
  assert.match(html, /rel="manifest" href="manifest\.json"/);
  assert.match(html, /property="og:title"/);
  assert.match(appSource, /TitleScreen/);
  assert.match(appSource, /GameSettingsPanel/);
  assert.match(appSource, /data-layout-key="title-screen"/);
  assert.match(appSource, /data-layout-key="settings-panel"/);
  assert.match(appSource, /gutterbonesTrack\(daily \? 'daily_start' : 'run_start'\)/);
  assert.match(appSource, /gutterbonesTrack\('run_end', \{ round \}\)/);
  assert.match(appSource, /gutterbonesTrack\('tutorial_complete'\)/);
  assert.ok(fs.existsSync(path.join(__dirname, "..", "manifest.json")), "manifest.json");
});

test("Opening screens step 1 — title CTA structure + branded loading", () => {
  // Title: one big PLAY (slam face), CONTINUE when save exists, cohesive secondaries — not the old 6-button neon mix.
  assert.match(appSource, /data-layout-key="title-play"/);
  assert.match(appSource, /className=\{`title-play-cta/);
  assert.match(appSource, /data-layout-key="title-continue"/);
  assert.match(appSource, /HOW TO PLAY/);
  assert.match(appSource, /title-alley-backdrop/);
  assert.match(appSource, /data-layout-key="title-mute"/);
  assert.match(appSource, /data-layout-key="title-settings"/);
  assert.match(appSource, /More · Credits/);
  assert.doesNotMatch(appSource, />TUTORIAL</);
  assert.doesNotMatch(appSource, /RECORDS \/ UNLOCKS/);
  // Loading: full-screen dark brand shell with wordmark + dice indicator (prefers-reduced-motion aware).
  assert.match(html, /id="gutterbones-boot-critical"/);
  assert.match(html, /gb-loading-wordmark/);
  assert.match(html, /gb-loading-dice/);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
  // Phone lineup: mugshot cards must not clip name/stats/quirk at 360–430 wide.
  assert.match(html, /max-width:\s*430px/);
  assert.match(html, /keep mugshot text readable/);
});

test("Opening screens step 2 — title hook, attract dice, lineup picker", () => {
  assert.match(appSource, /Wrong alley\. Wrong minute\./);
  assert.match(appSource, /data-layout-key="title-hook"/);
  assert.match(appSource, /TitleAttractDice/);
  assert.match(appSource, /data-layout-key="title-attract-dice"/);
  assert.match(html, /@keyframes titleAttractToss/);
  assert.match(appSource, /fireMenuPressJuice/);
  assert.match(appSource, /data-layout-key="lineup-start"/);
  assert.match(appSource, /lineup-start-cta/);
  assert.match(appSource, /data-layout-key="lineup-advanced-toggle"/);
  assert.match(appSource, /data-layout-key="lineup-back-title"/);
  assert.match(appSource, /data-layout-key="lineup-case-files"/);
  assert.match(appSource, /data-layout-key="lineup-safehouse"/);
  // Duplicate title menus removed from lineup; daily/learn/records live on title.
  assert.doesNotMatch(appSource, /data-layout-key="lineup-start"[\s\S]{0,2200}LEARN THE HUSTLE/);
  assert.doesNotMatch(appSource, /data-layout-key="lineup-start"[\s\S]{0,2200}>DAILY RUN</);
  assert.doesNotMatch(appSource, /data-layout-key="lineup-start"[\s\S]{0,2200}>RECORDS</);
});

test("Opening screens step 3 — guided first hand + once-per-arc prologue", () => {
  assert.match(tutorialSource, /FIRST_HAND_STEPS/);
  assert.match(tutorialSource, /advanceForFirstHand/);
  assert.match(appSource, /wantsGuidedFirstHand/);
  assert.match(appSource, /onPlay=\{handleTitlePlay\}/);
  assert.match(appSource, /guidedFirstHand:\s*true/);
  assert.match(appSource, /mode="firstHand"/);
  assert.match(appSource, /data-layout-key="first-hand-skip-tips"/);
  assert.match(appSource, /Skip tips/);
  assert.match(appSource, /skippedTips/);
  assert.match(appSource, /seenArcPrologues/);
  assert.match(appSource, /markArcPrologueSeen/);
  assert.match(appSource, /!panel\.src && !panel\.caption/);
  assert.match(appSource, /data-tutorial="score-sheet"/);
});

test("Opening screens step 4 — title↔PLAY gate + lazy scene art", () => {
  assert.match(html, /gb-screen-transition-titleplay/);
  assert.match(appSource, /titleGate:\s*true/);
  assert.match(appSource, /quickRollIdleInviteRef/);
  assert.match(appSource, /warmSceneArtForPhase/);
  assert.match(appSource, /preloadBootArt/);
  assert.match(appSource, /SCENE_ART_BY_PHASE/);
  assert.match(appSource, /bossTurf:\s*'assets\/art\/scenes\/boss-turf-pressure\.webp'/);
  assert.match(html, /assets\/art\/scenes\/boss-turf-pressure\.webp/);
  // Boss turf and non-title scenes must not be preloaded in <head>.
  assert.doesNotMatch(html, /rel="preload"[^>]+stairwell-descent/);
  assert.doesNotMatch(html, /rel="preload"[^>]+counting-cash/);
  assert.doesNotMatch(html, /rel="preload"[^>]+the-mod-bench/);
  assert.doesNotMatch(html, /rel="preload"[^>]+boss-turf-pressure/);
  assert.doesNotMatch(appSource, /preloadSceneArt\s*\(/);
  // Eager boot preload list must not include boss turf PNG/webp.
  assert.doesNotMatch(appSource, /preloadBootArt[\s\S]{0,400}boss-turf/);
});

test("Playtest 4 fixes (Oct 2026)", () => {
  assert.match(html, /rel="icon"[^>]+favicon\.ico/);
  assert.match(appSource, /CarvingDieTile/);
  assert.match(appSource, /rerollBoneSlot/);
  assert.match(appSource, /consumePill:\s*false/);
  assert.match(appSource, /FREE OPENING SNIFF/);
  assert.match(appSource, /!hasRolled \?[\s\S]*SIDE BET \(pre-roll\)/);
  assert.match(appSource, /lossExplanation && phase === 'PLAY'/);
  assert.match(appSource, /stashFillRate/);
  assert.match(appSource, /pillCurrencyHint/);
});

test("Phase 6f shop loan and audio settings present", () => {
  assert.match(appSource, /LOAN when cash is short/);
  assert.match(appSource, /SOUND \{audioMuted \? 'MUTED' : 'ON'\}/);
  assert.match(appSource, /Round \$\{round\} quota cleared/);
});

test("Phase 6c safehouse and favicon polish", () => {
  assert.match(html, /rel="icon"[^>]+favicon\.ico/);
  assert.match(html, /\/Dices-and-Devices\//);
  assert.match(html, /withAssetBase/);
  assert.match(html, /apple-touch-icon[^>]+gutterbones-card\.png/);
  assert.doesNotMatch(appSource, /UNLOCKS: \{upgrade\.unlocks\.join\(', '\)\}/);
  assert.match(appSource, /displayNameForUnlockId/);
  assert.match(storySource, /PANEL_ART_AVAILABLE/);
  assert.match(appSource, /PORTRAIT_ART/);
  assert.match(appSource, /assets\/art\/personas\/card-counter\.webp/);
  assert.match(appSource, /FACE_SYMBOL_ART/);
  assert.match(appSource, /ITEM_ART/);
  assert.match(appSource, /assets\/art\/hardware\/loaded-die\.webp/);
  assert.match(appSource, /assets\/art\/contraband\/gold-face\.webp/);
});

test("Pro polish roll and transition hooks", () => {
  assert.match(appSource, /transitionToPhase/);
  assert.match(appSource, /DICE_LAND_STAGGER_MS/);
  assert.match(appSource, /AudioSystem\.dieThud/);
  assert.match(appSource, /score-row-fixed/);
  assert.match(appSource, /tutorial-coach-mask/);
  assert.match(appSource, /roll-ready-pulse-inner/);
  assert.match(html, /@keyframes rollReadyPulse[\s\S]*?box-shadow: 0 6px 0 #7a003d/);
  const rollReadyPulseBlock = html.match(/@keyframes rollReadyPulse\s*\{[\s\S]*?\n\s*\}/);
  assert.ok(rollReadyPulseBlock, "rollReadyPulse keyframes block");
  assert.doesNotMatch(rollReadyPulseBlock[0], /translateY\(-1px\)/);
  const audioSource = fs.readFileSync(
    path.join(__dirname, "../assets/audio/gutterbones-audio.js"),
    "utf8",
  );
  assert.match(audioSource, /dieThud\(/);
});

test("Referenced local artwork exists", () => {
  const refs = [
    ...html.matchAll(/['"`](assets\/[\w/.-]+\.(?:png|jpg|webp|svg))['"`]/g),
  ];
  assert.ok(refs.length > 10);
  for (const [, asset] of refs)
    assert.ok(fs.existsSync(path.join(__dirname, "..", asset)), asset);
});
