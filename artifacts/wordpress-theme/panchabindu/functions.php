<?php
/**
 * Panchabindu theme bootstrap.
 *
 * Everything the theme needs is loaded from inc/. The files are deliberately
 * small and single-purpose so an operator can find a knob without reading the
 * whole theme.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

define( 'PB_THEME_VERSION', '1.0.0' );
define( 'PB_THEME_DIR', get_template_directory() );
define( 'PB_THEME_URI', get_template_directory_uri() );

require_once PB_THEME_DIR . '/inc/setup.php';
require_once PB_THEME_DIR . '/inc/catalog.php';
require_once PB_THEME_DIR . '/inc/product-metabox.php';
require_once PB_THEME_DIR . '/inc/settings.php';
require_once PB_THEME_DIR . '/inc/template-tags.php';
require_once PB_THEME_DIR . '/inc/seeder.php';
