<?php
/**
 * Category tiles — the shop categories, with live product counts.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

$pb_terms = get_terms(
	array(
		'taxonomy'   => PB_PRODUCT_TAX,
		'hide_empty' => true,
	)
);

if ( is_wp_error( $pb_terms ) || empty( $pb_terms ) ) {
	return;
}

$pb_title = isset( $args['title'] ) ? (string) $args['title'] : pb_t( 'জনপ্রিয় ক্যাটাগরি', 'Shop by category' );
?>
<section class="pb-section">
	<div class="pb-container">
		<div class="pb-section__head">
			<h2 class="pb-section__title"><?php echo esc_html( $pb_title ); ?></h2>
			<a class="pb-section__link" href="<?php echo esc_url( pb_shop_url() ); ?>">
				<?php echo esc_html( pb_t( 'সব পণ্য', 'All products' ) ); ?>
			</a>
		</div>

		<div class="pb-cats">
			<?php foreach ( $pb_terms as $pb_term ) : ?>
				<?php $pb_link = get_term_link( $pb_term ); ?>
				<?php if ( is_wp_error( $pb_link ) ) : ?>
					<?php continue; ?>
				<?php endif; ?>
				<a class="pb-cat" href="<?php echo esc_url( $pb_link ); ?>">
					<span class="pb-cat__count"><?php echo esc_html( pb_number( $pb_term->count ) . ' ' . pb_t( 'পণ্য', 'items' ) ); ?></span>
					<span class="pb-cat__name"><?php echo esc_html( pb_term_name( $pb_term ) ); ?></span>
				</a>
			<?php endforeach; ?>
		</div>
	</div>
</section>
