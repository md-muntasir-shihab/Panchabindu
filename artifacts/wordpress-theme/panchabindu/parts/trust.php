<?php
/**
 * Trust strip — the three reassurances from the storefront.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

$pb_items = (array) pb_opt( 'trust', array() );
$pb_items = array_values( array_filter( $pb_items, static fn( $item ) => is_array( $item ) && ( '' !== trim( (string) ( $item['title_bn'] ?? '' ) ) || '' !== trim( (string) ( $item['title_en'] ?? '' ) ) ) ) );

if ( empty( $pb_items ) ) {
	return;
}

$pb_icons = array( 'truck', 'shield', 'coin' );
?>
<section class="pb-section" aria-label="<?php echo esc_attr( pb_t( 'সেবার তথ্য', 'Service highlights' ) ); ?>">
	<div class="pb-container">
		<div class="pb-trust">
			<?php foreach ( $pb_items as $pb_index => $pb_item ) : ?>
				<div class="pb-trust__item">
					<span class="pb-trust__icon">
						<?php echo pb_icon( $pb_icons[ $pb_index % count( $pb_icons ) ] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					</span>
					<div>
						<p class="pb-trust__title"><?php echo esc_html( pb_t( (string) ( $pb_item['title_bn'] ?? '' ), (string) ( $pb_item['title_en'] ?? '' ) ) ); ?></p>
						<p class="pb-trust__desc"><?php echo esc_html( pb_t( (string) ( $pb_item['desc_bn'] ?? '' ), (string) ( $pb_item['desc_en'] ?? '' ) ) ); ?></p>
					</div>
				</div>
			<?php endforeach; ?>
		</div>
	</div>
</section>
