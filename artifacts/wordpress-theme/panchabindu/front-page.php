<?php
/**
 * Homepage — renders the sections enabled in Appearance → পঞ্চবিন্দু সেটিংস.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();

foreach ( pb_visible_sections() as $pb_section ) {
	$pb_type = (string) $pb_section['type'];

	switch ( $pb_type ) {
		case 'hero':
			get_template_part( 'parts/hero' );
			break;

		case 'trust_strip':
			get_template_part( 'parts/trust' );
			break;

		case 'categories':
			get_template_part( 'parts/categories', null, array( 'title' => pb_section_title( $pb_section ) ) );
			break;

		case 'featured_products':
			get_template_part( 'parts/products', null, array( 'mode' => 'featured', 'title' => pb_section_title( $pb_section ) ) );
			break;

		case 'new_arrivals':
			get_template_part( 'parts/products', null, array( 'mode' => 'new', 'title' => pb_section_title( $pb_section ) ) );
			break;

		case 'best_sellers':
			get_template_part( 'parts/products', null, array( 'mode' => 'best', 'title' => pb_section_title( $pb_section ) ) );
			break;

		case 'promo_banner':
			get_template_part( 'parts/promo' );
			break;
	}
}

get_footer();
