<?php
/**
 * Static page (about, contact, policies).
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();

while ( have_posts() ) :
	the_post();

	$pb_page_id = (int) get_the_ID();
	$pb_title   = pb_t( get_the_title( $pb_page_id ), (string) get_post_meta( $pb_page_id, '_pb_title_en', true ) );
	$pb_content = get_post_field( 'post_content', $pb_page_id );

	if ( pb_is_en() ) {
		$pb_en = (string) get_post_meta( $pb_page_id, '_pb_content_en', true );
		if ( '' !== trim( $pb_en ) ) {
			$pb_content = $pb_en;
		}
	}
	?>
	<div class="pb-container">
		<div class="pb-page-head">
			<h1 class="pb-page-head__title"><?php echo esc_html( $pb_title ); ?></h1>
		</div>

		<article class="pb-prose entry-content">
			<?php echo wp_kses_post( apply_filters( 'the_content', $pb_content ) ); ?>
		</article>
	</div>
	<?php
endwhile;

get_footer();
