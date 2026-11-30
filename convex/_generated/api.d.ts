/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as actions from "../actions.js";
import type * as alerts from "../alerts.js";
import type * as auth from "../auth.js";
import type * as authLimits from "../authLimits.js";
import type * as brand from "../brand.js";
import type * as businesses from "../businesses.js";
import type * as channels_provider from "../channels/provider.js";
import type * as channels_telegram from "../channels/telegram.js";
import type * as channels_whatsapp from "../channels/whatsapp.js";
import type * as characters from "../characters.js";
import type * as competitors from "../competitors.js";
import type * as copilot from "../copilot.js";
import type * as crons from "../crons.js";
import type * as davi from "../davi.js";
import type * as demoLogin from "../demoLogin.js";
import type * as diary from "../diary.js";
import type * as dossie from "../dossie.js";
import type * as http from "../http.js";
import type * as imageAi from "../imageAi.js";
import type * as impact from "../impact.js";
import type * as ingest_apifyGoogleMaps from "../ingest/apifyGoogleMaps.js";
import type * as ingest_apifyIfood from "../ingest/apifyIfood.js";
import type * as ingest_apifyReclameAqui from "../ingest/apifyReclameAqui.js";
import type * as ingest_credentials from "../ingest/credentials.js";
import type * as ingest_googlePlaces from "../ingest/googlePlaces.js";
import type * as ingest_http from "../ingest/http.js";
import type * as ingest_instagramComments from "../ingest/instagramComments.js";
import type * as ingest_pageSpeed from "../ingest/pageSpeed.js";
import type * as ingest_store from "../ingest/store.js";
import type * as ingest_sync from "../ingest/sync.js";
import type * as insights from "../insights.js";
import type * as instagram from "../instagram.js";
import type * as integrations from "../integrations.js";
import type * as knowledge from "../knowledge.js";
import type * as lia from "../lia.js";
import type * as lib_acting from "../lib/acting.js";
import type * as lib_alertHtml from "../lib/alertHtml.js";
import type * as lib_alerts from "../lib/alerts.js";
import type * as lib_ambiguity from "../lib/ambiguity.js";
import type * as lib_approve from "../lib/approve.js";
import type * as lib_authEmail from "../lib/authEmail.js";
import type * as lib_autonomy from "../lib/autonomy.js";
import type * as lib_base64 from "../lib/base64.js";
import type * as lib_brandKit from "../lib/brandKit.js";
import type * as lib_calendar from "../lib/calendar.js";
import type * as lib_characterCatalog from "../lib/characterCatalog.js";
import type * as lib_characterEditor from "../lib/characterEditor.js";
import type * as lib_characterFace from "../lib/characterFace.js";
import type * as lib_characterFraming from "../lib/characterFraming.js";
import type * as lib_characterMouth from "../lib/characterMouth.js";
import type * as lib_characterSelfie from "../lib/characterSelfie.js";
import type * as lib_chatGuards from "../lib/chatGuards.js";
import type * as lib_clicks from "../lib/clicks.js";
import type * as lib_contracts_brand from "../lib/contracts/brand.js";
import type * as lib_contracts_character from "../lib/contracts/character.js";
import type * as lib_copilot from "../lib/copilot.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_demoExamples from "../lib/demoExamples.js";
import type * as lib_demoMedia from "../lib/demoMedia.js";
import type * as lib_demoScope from "../lib/demoScope.js";
import type * as lib_diary from "../lib/diary.js";
import type * as lib_dossie from "../lib/dossie.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_emailNotice from "../lib/emailNotice.js";
import type * as lib_faceFrame from "../lib/faceFrame.js";
import type * as lib_faceKit from "../lib/faceKit.js";
import type * as lib_faceKitGen from "../lib/faceKitGen.js";
import type * as lib_faceKitPrompt from "../lib/faceKitPrompt.js";
import type * as lib_formatAdvice from "../lib/formatAdvice.js";
import type * as lib_formatPlan from "../lib/formatPlan.js";
import type * as lib_freezeBrand from "../lib/freezeBrand.js";
import type * as lib_gallery from "../lib/gallery.js";
import type * as lib_gemini from "../lib/gemini.js";
import type * as lib_giftPromise from "../lib/giftPromise.js";
import type * as lib_guards from "../lib/guards.js";
import type * as lib_heuristics from "../lib/heuristics.js";
import type * as lib_imageAi from "../lib/imageAi.js";
import type * as lib_imageSniff from "../lib/imageSniff.js";
import type * as lib_ingest from "../lib/ingest.js";
import type * as lib_instagram from "../lib/instagram.js";
import type * as lib_learning from "../lib/learning.js";
import type * as lib_libraryNoise from "../lib/libraryNoise.js";
import type * as lib_lookTypes from "../lib/lookTypes.js";
import type * as lib_looks from "../lib/looks.js";
import type * as lib_mapsLink from "../lib/mapsLink.js";
import type * as lib_messaging_core from "../lib/messaging/core.js";
import type * as lib_messaging_telegram from "../lib/messaging/telegram.js";
import type * as lib_messaging_types from "../lib/messaging/types.js";
import type * as lib_messaging_whatsapp from "../lib/messaging/whatsapp.js";
import type * as lib_metricsSource from "../lib/metricsSource.js";
import type * as lib_music from "../lib/music.js";
import type * as lib_musicValidators from "../lib/musicValidators.js";
import type * as lib_narration from "../lib/narration.js";
import type * as lib_niche from "../lib/niche.js";
import type * as lib_nurture from "../lib/nurture.js";
import type * as lib_onboardingProfile from "../lib/onboardingProfile.js";
import type * as lib_openingHours from "../lib/openingHours.js";
import type * as lib_openingHoursText from "../lib/openingHoursText.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_photoFix from "../lib/photoFix.js";
import type * as lib_plan from "../lib/plan.js";
import type * as lib_playbook_catalog from "../lib/playbook/catalog.js";
import type * as lib_playbook_index from "../lib/playbook/index.js";
import type * as lib_png from "../lib/png.js";
import type * as lib_portraitFrame from "../lib/portraitFrame.js";
import type * as lib_portraitGen from "../lib/portraitGen.js";
import type * as lib_portraitImage from "../lib/portraitImage.js";
import type * as lib_portraitPrompt from "../lib/portraitPrompt.js";
import type * as lib_postEdit from "../lib/postEdit.js";
import type * as lib_postWarnings from "../lib/postWarnings.js";
import type * as lib_postingTimes from "../lib/postingTimes.js";
import type * as lib_promiseGuard from "../lib/promiseGuard.js";
import type * as lib_promiseJudge from "../lib/promiseJudge.js";
import type * as lib_protect from "../lib/protect.js";
import type * as lib_publicPage from "../lib/publicPage.js";
import type * as lib_reel from "../lib/reel.js";
import type * as lib_reelCharacter from "../lib/reelCharacter.js";
import type * as lib_reelStyle from "../lib/reelStyle.js";
import type * as lib_reelValidators from "../lib/reelValidators.js";
import type * as lib_render from "../lib/render.js";
import type * as lib_reportHtml from "../lib/reportHtml.js";
import type * as lib_research from "../lib/research.js";
import type * as lib_reviewThemes from "../lib/reviewThemes.js";
import type * as lib_rotation from "../lib/rotation.js";
import type * as lib_schedule from "../lib/schedule.js";
import type * as lib_serviceRule from "../lib/serviceRule.js";
import type * as lib_siteSeo from "../lib/siteSeo.js";
import type * as lib_slides from "../lib/slides.js";
import type * as lib_sources from "../lib/sources.js";
import type * as lib_stats from "../lib/stats.js";
import type * as lib_suggestions from "../lib/suggestions.js";
import type * as lib_telegramLinks from "../lib/telegramLinks.js";
import type * as lib_tenancy from "../lib/tenancy.js";
import type * as lib_text from "../lib/text.js";
import type * as lib_theme from "../lib/theme.js";
import type * as lib_trendJudge from "../lib/trendJudge.js";
import type * as lib_trendScore from "../lib/trendScore.js";
import type * as lib_triage from "../lib/triage.js";
import type * as lib_visemes from "../lib/visemes.js";
import type * as lib_visibility from "../lib/visibility.js";
import type * as lib_voiceScript from "../lib/voiceScript.js";
import type * as lib_wav from "../lib/wav.js";
import type * as lib_whatsapp from "../lib/whatsapp.js";
import type * as lib_workOrders from "../lib/workOrders.js";
import type * as lib_writingStyle from "../lib/writingStyle.js";
import type * as links from "../links.js";
import type * as linksHttp from "../linksHttp.js";
import type * as maya from "../maya.js";
import type * as media from "../media.js";
import type * as messaging from "../messaging.js";
import type * as music from "../music.js";
import type * as nina from "../nina.js";
import type * as onboarding from "../onboarding.js";
import type * as parcerias from "../parcerias.js";
import type * as photoFixNode from "../photoFixNode.js";
import type * as portraitsNode from "../portraitsNode.js";
import type * as posts from "../posts.js";
import type * as preview from "../preview.js";
import type * as radar from "../radar.js";
import type * as render from "../render.js";
import type * as reports from "../reports.js";
import type * as research from "../research.js";
import type * as runs from "../runs.js";
import type * as scheduled from "../scheduled.js";
import type * as seed from "../seed.js";
import type * as seo from "../seo.js";
import type * as signals from "../signals.js";
import type * as tables_growth from "../tables/growth.js";
import type * as tables_ops from "../tables/ops.js";
import type * as team from "../team.js";
import type * as telegram from "../telegram.js";
import type * as telegramHttp from "../telegramHttp.js";
import type * as tenancy from "../tenancy.js";
import type * as theo from "../theo.js";
import type * as trends from "../trends.js";
import type * as tts from "../tts.js";
import type * as vera from "../vera.js";
import type * as whatsapp from "../whatsapp.js";
import type * as whatsappHttp from "../whatsappHttp.js";
import type * as workOrders from "../workOrders.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  actions: typeof actions;
  alerts: typeof alerts;
  auth: typeof auth;
  authLimits: typeof authLimits;
  brand: typeof brand;
  businesses: typeof businesses;
  "channels/provider": typeof channels_provider;
  "channels/telegram": typeof channels_telegram;
  "channels/whatsapp": typeof channels_whatsapp;
  characters: typeof characters;
  competitors: typeof competitors;
  copilot: typeof copilot;
  crons: typeof crons;
  davi: typeof davi;
  demoLogin: typeof demoLogin;
  diary: typeof diary;
  dossie: typeof dossie;
  http: typeof http;
  imageAi: typeof imageAi;
  impact: typeof impact;
  "ingest/apifyGoogleMaps": typeof ingest_apifyGoogleMaps;
  "ingest/apifyIfood": typeof ingest_apifyIfood;
  "ingest/apifyReclameAqui": typeof ingest_apifyReclameAqui;
  "ingest/credentials": typeof ingest_credentials;
  "ingest/googlePlaces": typeof ingest_googlePlaces;
  "ingest/http": typeof ingest_http;
  "ingest/instagramComments": typeof ingest_instagramComments;
  "ingest/pageSpeed": typeof ingest_pageSpeed;
  "ingest/store": typeof ingest_store;
  "ingest/sync": typeof ingest_sync;
  insights: typeof insights;
  instagram: typeof instagram;
  integrations: typeof integrations;
  knowledge: typeof knowledge;
  lia: typeof lia;
  "lib/acting": typeof lib_acting;
  "lib/alertHtml": typeof lib_alertHtml;
  "lib/alerts": typeof lib_alerts;
  "lib/ambiguity": typeof lib_ambiguity;
  "lib/approve": typeof lib_approve;
  "lib/authEmail": typeof lib_authEmail;
  "lib/autonomy": typeof lib_autonomy;
  "lib/base64": typeof lib_base64;
  "lib/brandKit": typeof lib_brandKit;
  "lib/calendar": typeof lib_calendar;
  "lib/characterCatalog": typeof lib_characterCatalog;
  "lib/characterEditor": typeof lib_characterEditor;
  "lib/characterFace": typeof lib_characterFace;
  "lib/characterFraming": typeof lib_characterFraming;
  "lib/characterMouth": typeof lib_characterMouth;
  "lib/characterSelfie": typeof lib_characterSelfie;
  "lib/chatGuards": typeof lib_chatGuards;
  "lib/clicks": typeof lib_clicks;
  "lib/contracts/brand": typeof lib_contracts_brand;
  "lib/contracts/character": typeof lib_contracts_character;
  "lib/copilot": typeof lib_copilot;
  "lib/crypto": typeof lib_crypto;
  "lib/demoExamples": typeof lib_demoExamples;
  "lib/demoMedia": typeof lib_demoMedia;
  "lib/demoScope": typeof lib_demoScope;
  "lib/diary": typeof lib_diary;
  "lib/dossie": typeof lib_dossie;
  "lib/email": typeof lib_email;
  "lib/emailNotice": typeof lib_emailNotice;
  "lib/faceFrame": typeof lib_faceFrame;
  "lib/faceKit": typeof lib_faceKit;
  "lib/faceKitGen": typeof lib_faceKitGen;
  "lib/faceKitPrompt": typeof lib_faceKitPrompt;
  "lib/formatAdvice": typeof lib_formatAdvice;
  "lib/formatPlan": typeof lib_formatPlan;
  "lib/freezeBrand": typeof lib_freezeBrand;
  "lib/gallery": typeof lib_gallery;
  "lib/gemini": typeof lib_gemini;
  "lib/giftPromise": typeof lib_giftPromise;
  "lib/guards": typeof lib_guards;
  "lib/heuristics": typeof lib_heuristics;
  "lib/imageAi": typeof lib_imageAi;
  "lib/imageSniff": typeof lib_imageSniff;
  "lib/ingest": typeof lib_ingest;
  "lib/instagram": typeof lib_instagram;
  "lib/learning": typeof lib_learning;
  "lib/libraryNoise": typeof lib_libraryNoise;
  "lib/lookTypes": typeof lib_lookTypes;
  "lib/looks": typeof lib_looks;
  "lib/mapsLink": typeof lib_mapsLink;
  "lib/messaging/core": typeof lib_messaging_core;
  "lib/messaging/telegram": typeof lib_messaging_telegram;
  "lib/messaging/types": typeof lib_messaging_types;
  "lib/messaging/whatsapp": typeof lib_messaging_whatsapp;
  "lib/metricsSource": typeof lib_metricsSource;
  "lib/music": typeof lib_music;
  "lib/musicValidators": typeof lib_musicValidators;
  "lib/narration": typeof lib_narration;
  "lib/niche": typeof lib_niche;
  "lib/nurture": typeof lib_nurture;
  "lib/onboardingProfile": typeof lib_onboardingProfile;
  "lib/openingHours": typeof lib_openingHours;
  "lib/openingHoursText": typeof lib_openingHoursText;
  "lib/permissions": typeof lib_permissions;
  "lib/photoFix": typeof lib_photoFix;
  "lib/plan": typeof lib_plan;
  "lib/playbook/catalog": typeof lib_playbook_catalog;
  "lib/playbook/index": typeof lib_playbook_index;
  "lib/png": typeof lib_png;
  "lib/portraitFrame": typeof lib_portraitFrame;
  "lib/portraitGen": typeof lib_portraitGen;
  "lib/portraitImage": typeof lib_portraitImage;
  "lib/portraitPrompt": typeof lib_portraitPrompt;
  "lib/postEdit": typeof lib_postEdit;
  "lib/postWarnings": typeof lib_postWarnings;
  "lib/postingTimes": typeof lib_postingTimes;
  "lib/promiseGuard": typeof lib_promiseGuard;
  "lib/promiseJudge": typeof lib_promiseJudge;
  "lib/protect": typeof lib_protect;
  "lib/publicPage": typeof lib_publicPage;
  "lib/reel": typeof lib_reel;
  "lib/reelCharacter": typeof lib_reelCharacter;
  "lib/reelStyle": typeof lib_reelStyle;
  "lib/reelValidators": typeof lib_reelValidators;
  "lib/render": typeof lib_render;
  "lib/reportHtml": typeof lib_reportHtml;
  "lib/research": typeof lib_research;
  "lib/reviewThemes": typeof lib_reviewThemes;
  "lib/rotation": typeof lib_rotation;
  "lib/schedule": typeof lib_schedule;
  "lib/serviceRule": typeof lib_serviceRule;
  "lib/siteSeo": typeof lib_siteSeo;
  "lib/slides": typeof lib_slides;
  "lib/sources": typeof lib_sources;
  "lib/stats": typeof lib_stats;
  "lib/suggestions": typeof lib_suggestions;
  "lib/telegramLinks": typeof lib_telegramLinks;
  "lib/tenancy": typeof lib_tenancy;
  "lib/text": typeof lib_text;
  "lib/theme": typeof lib_theme;
  "lib/trendJudge": typeof lib_trendJudge;
  "lib/trendScore": typeof lib_trendScore;
  "lib/triage": typeof lib_triage;
  "lib/visemes": typeof lib_visemes;
  "lib/visibility": typeof lib_visibility;
  "lib/voiceScript": typeof lib_voiceScript;
  "lib/wav": typeof lib_wav;
  "lib/whatsapp": typeof lib_whatsapp;
  "lib/workOrders": typeof lib_workOrders;
  "lib/writingStyle": typeof lib_writingStyle;
  links: typeof links;
  linksHttp: typeof linksHttp;
  maya: typeof maya;
  media: typeof media;
  messaging: typeof messaging;
  music: typeof music;
  nina: typeof nina;
  onboarding: typeof onboarding;
  parcerias: typeof parcerias;
  photoFixNode: typeof photoFixNode;
  portraitsNode: typeof portraitsNode;
  posts: typeof posts;
  preview: typeof preview;
  radar: typeof radar;
  render: typeof render;
  reports: typeof reports;
  research: typeof research;
  runs: typeof runs;
  scheduled: typeof scheduled;
  seed: typeof seed;
  seo: typeof seo;
  signals: typeof signals;
  "tables/growth": typeof tables_growth;
  "tables/ops": typeof tables_ops;
  team: typeof team;
  telegram: typeof telegram;
  telegramHttp: typeof telegramHttp;
  tenancy: typeof tenancy;
  theo: typeof theo;
  trends: typeof trends;
  tts: typeof tts;
  vera: typeof vera;
  whatsapp: typeof whatsapp;
  whatsappHttp: typeof whatsappHttp;
  workOrders: typeof workOrders;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
