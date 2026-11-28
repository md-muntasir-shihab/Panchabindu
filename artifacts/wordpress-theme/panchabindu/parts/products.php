<?php
/**
 * Product rail for the homepage (featured / new arrivals / best sellers).
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

$pb_mode  = isset( $args['mode'] ) ? (string) $args['mode'] : 'new';
$pb_title = isset( $args['title'] ) ? (string) $args['title'] : '';
$pb_query = pb_products_query( $pb_mode, 4 );

if ( ! $pb_query->have_posts() ) {
	wp_reset_postdata();
	return;
}

$pb_shop = get_post_type_archive_link( PB_PRODUCT_TYPE );
?>
<section class="pb-section">
	<div class="pb-container">
		<div class="pb-section__head">
			<h2 class="pb-section__title"><?php echo esc_html( $pb_title ); ?></h2>
			<?php if ( $pb_shop ) : ?>
				<a class="pb-section__link" href="<?php echo esc_url( $pb_shop ); ?>">
					<?php echo esc_html( pb_t( 'সব দেখুন', 'View all' ) ); ?>
				</a>
			<?php endif; ?>
		</div>

		<div class="pb-grid">
			<?php
			while ( $pb_query->have_posts() ) :
				$pb_query->the_post();
				pb_product_card( (int) get_the_ID() );
			endwhile;
			?>
		</div>
	</div>
</section>
<?php
wp_reset_postdata();
