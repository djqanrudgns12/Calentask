import pkg from '../../package.json'

/**
 * package.json 기준 앱 단일 버전 원본 및 캐시 버스팅 에셋 경로.
 */
export const APP_VERSION = pkg.version
export const APP_VERSION_LABEL = `v${APP_VERSION}`
export const APP_ICON_URL = `/icon-192x192.png?v=${APP_VERSION}`
export const APP_ICON_LARGE_URL = `/icon-512x512.png?v=${APP_VERSION}`
export const APP_LOGO_WEBP_URL = `/assets/icons/macos/app-logo.webp?v=${APP_VERSION}`
