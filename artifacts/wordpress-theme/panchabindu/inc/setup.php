<?php
/**
 * Theme setup, assets and the Bangla/English switch.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

/**
 * Register theme supports, menus and image sizes.
 */
function pb_setup(): void {
	load_theme_textdomain( 'panchabindu', PB_THEME_DIR . '/languages' );

	add_theme_support( 'title-tag' );
	add_theme_support( 'post-thumbnails' );
	add_theme_support( 'automatic-feed-links' );
	add_theme_support( 'custom-logo', array( 'height' => 80, 'width' => 240, 'flex-height' => true, 'flex-width' => true ) );
	add_theme_support( 'html5', array( 'search-form', 'gallery', 'caption', 'style', 'script', 'navigation-widgets' ) );
	add_theme_support( 'responsive-embeds' );
	add_theme_support( 'align-wide' );

	register_nav_menus(
		array(
			'primary' => __( 'প্রধান মেনু', 'panchabindu' ),
			'footer'  => __( 'ফুটারের লিংক', 'panchabindu' ),
			'legal'   => __( 'নীতিমালার লিংক', 'panchabindu' ),
		)
	);

	add_image_size( 'pb-card', 640, 640, true );
	add_image_size( 'pb-wide', 1280, 720, true );
}
add_action( 'after_setup_theme', 'pb_setup' );

/**
 * Content width for embeds.
 */
function pb_content_width(): void {
	$GLOBALS['content_width'] = 1280;
}
add_action( 'after_setup_theme', 'pb_content_width', 0 );

/**
 * Fonts are the same families the React storefront uses. Filter with
 * `panchabindu_google_fonts` (return false) to keep the site fully offline.
 */
function pb_fonts_url(): string {
	if ( ! apply_filters( 'panchabindu_google_fonts', true ) ) {
		return '';
	}

	$families = array(
		'Cormorant+Garamond:wght@500;600;700',
		'Inter:wght@400;500;600;700',
		'Noto+Sans+Bengali:wght@400;500;600;700',
		'Space+Mono:wght@400;700',
	);

	return 'https://fonts.googleapis.com/css2?family=' . implode( '&family=', $families ) . '&display=swap';
}

/**
 * Front-end assets.
 */
function pb_enqueue_assets(): void {
	$fonts = pb_fonts_url();
	if ( $fonts ) {
		wp_enqueue_style( 'pb-fonts', $fonts, array(), null );
	}

	wp_enqueue_style( 'pb-style', get_stylesheet_uri(), array(), PB_THEME_VERSION );

	$accent = pb_opt( 'accent', '#1B4332' );
	$rotate = (int) pb_opt( 'hero_rotate_seconds', 3 ) * 1000;
	$inline = sprintf(
		':root{--pb-accent:%1$s;--pb-accent-hover:color-mix(in srgb, %1$s 86%%, #000);}',
		esc_attr( $accent )
	);
	wp_add_inline_style( 'pb-style', $inline );

	wp_enqueue_script( 'pb-site', PB_THEME_URI . '/assets/js/site.js', array(), PB_THEME_VERSION, true );
	wp_localize_script(
		'pb-site',
		'pbData',
		array(
			'rotateMs' => max( 2000, min( 15000, $rotate ) ),
			'labels'   => array(
				'openMenu'  => pb_t( 'মেনু খুলুন', 'Open menu' ),
				'closeMenu' => pb_t( 'মেনু বন্ধ করুন', 'Close menu' ),
			),
		)
	);

	if ( is_front_page() ) {
		wp_enqueue_script( 'pb-hero', PB_THEME_URI . '/assets/js/hero.js', array( 'pb-site' ), PB_THEME_VERSION, true );
	}
}
add_action( 'wp_enqueue_scripts', 'pb_enqueue_assets' );

/**
 * Resource hints for the font host.
 */
function pb_resource_hints( array $hints, string $relation ): array {
	if ( 'preconnect' === $relation && pb_fonts_url() ) {
		$hints[] = array( 'href' => 'https://fonts.gstatic.com', 'crossorigin' => 'anonymous' );
		$hints[] = 'https://fonts.googleapis.com';
	}
	return $hints;
}
add_filter( 'wp_resource_hints', 'pb_resource_hints', 10, 2 );

/**
 * Theme body classes.
 */
function pb_body_classes( array $classes ): array {
	$classes[] = 'pb-storefront';
	if ( pb_is_en() ) {
		$classes[] = 'pb-lang-en';
	}
	return $classes;
}
add_filter( 'body_class', 'pb_body_classes' );

/**
 * Current language: Bangla by default, English when `?lang=en` (or cookie).
 *
 * @return string Either `bn` or `en`.
 */
function pb_lang(): string {
	static $lang = null;

	if ( null !== $lang ) {
		return $lang;
	}

	$lang = 'bn';

	if ( isset( $_GET['lang'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$requested = sanitize_key( wp_unslash( $_GET['lang'] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( in_array( $requested, array( 'bn', 'en' ), true ) ) {
			$lang = $requested;
			if ( ! headers_sent() ) {
				setcookie( 'pb_lang', $lang, time() + MONTH_IN_SECONDS, COOKIEPATH ? COOKIEPATH : '/' );
			}
		}
	} elseif ( isset( $_COOKIE['pb_lang'] ) ) {
		$cookie = sanitize_key( wp_unslash( $_COOKIE['pb_lang'] ) );
		if ( in_array( $cookie, array( 'bn', 'en' ), true ) ) {
			$lang = $cookie;
		}
	}

	return $lang;
}

/**
 * True when the visitor picked English.
 */
function pb_is_en(): bool {
	return 'en' === pb_lang();
}

/**
 * Pick the Bangla or English string for the current language.
 */
function pb_t( string $bn, string $en = '' ): string {
	if ( pb_is_en() && '' !== $en ) {
		return $en;
	}
	return $bn;
}

/**
 * URL that switches the language but keeps the current page.
 */
function pb_lang_url( string $lang ): string {
	$current = home_url( add_query_arg( array() ) );
	return add_query_arg( 'lang', $lang, $current );
}
