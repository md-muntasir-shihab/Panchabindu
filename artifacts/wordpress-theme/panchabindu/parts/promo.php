<?php
/**
 * Coupon banner.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

if ( ! pb_opt( 'promo_enabled' ) ) {
	return;
}

$pb_title = pb_t( (string) pb_opt( 'promo_title_bn', '' ), (string) pb_opt( 'promo_title_en', '' ) );
$pb_code  = (string) pb_opt( 'promo_code', '' );
$pb_label = pb_t( (string) pb_opt( 'promo_label_bn', '' ), (string) pb_opt( 'promo_label_en', '' ) );

if ( '' === trim( $pb_title ) ) {
	return;
}

$pb_shop = get_post_type_archive_link( PB_PRODUCT_TYPE );
?>
<section class="pb-section">
	<div class="pb-container">
		<div class="pb-promo">
			<div>
				<?php if ( '' !== trim( $pb_label ) ) : ?>
					<p class="pb-eyebrow" style="margin:0 0 4px;"><?php echo esc_html( $pb_label ); ?></p>
				<?php endif; ?>
				<h2 class="pb-promo__title"><?php echo esc_html( $pb_title ); ?></h2>
			</div>
			<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
				<?php if ( '' !== trim( $pb_code ) ) : ?>
					<span class="pb-promo__code"><?php echo esc_html( $pb_code ); ?></span>
				<?php endif; ?>
				<?php if ( $pb_shop ) : ?>
					<a class="pb-btn" href="<?php echo esc_url( $pb_shop ); ?>"><?php echo esc_html( pb_t( 'কেনাকাটা করুন', 'Shop now' ) ); ?></a>
				<?php endif; ?>
			</div>
		</div>
	</div>
</section>
