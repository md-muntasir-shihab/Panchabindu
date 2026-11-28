<?php
/**
 * Footer: brand column, link columns, legal row and the mobile tab bar.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

$shop_url     = get_post_type_archive_link( PB_PRODUCT_TYPE );
$shop_url     = $shop_url ? $shop_url : home_url( '/' );
$contact_page = get_page_by_path( 'contact' );
$contact_url  = $contact_page instanceof WP_Post ? get_permalink( $contact_page ) : $shop_url;
?>
</main>

<footer class="pb-footer">
	<div class="pb-container">
		<div class="pb-footer__grid">
			<div>
				<div class="pb-brand" style="margin-bottom:10px;">
					<span class="pb-brand__mark" aria-hidden="true"><?php echo esc_html( pb_brand_initial() ); ?></span>
					<span class="pb-brand__text">
						<span class="pb-brand__name"><?php echo esc_html( pb_brand_name() ); ?></span>
					</span>
				</div>
				<p><?php echo esc_html( pb_t( (string) pb_opt( 'tagline_bn', '' ), (string) pb_opt( 'tagline_en', '' ) ) ); ?></p>
				<p style="margin:0 0 4px;">
					<a href="<?php echo esc_url( pb_phone_url() ); ?>"><?php echo esc_html( (string) pb_opt( 'phone', '' ) ); ?></a>
				</p>
				<p style="margin:0 0 4px;">
					<a href="mailto:<?php echo esc_attr( (string) pb_opt( 'email', '' ) ); ?>"><?php echo esc_html( (string) pb_opt( 'email', '' ) ); ?></a>
				</p>
				<p style="margin:0;"><?php echo esc_html( pb_t( (string) pb_opt( 'address_bn', '' ), (string) pb_opt( 'address_en', '' ) ) ); ?></p>
			</div>

			<div>
				<p class="pb-footer__title"><?php echo esc_html( pb_t( 'দোকান', 'Shop' ) ); ?></p>
				<?php
				if ( has_nav_menu( 'footer' ) ) {
					wp_nav_menu(
						array(
							'theme_location' => 'footer',
							'container'      => false,
							'depth'          => 1,
							'menu_class'     => 'pb-footer__list',
						)
					);
				} else {
					?>
					<ul>
						<li><a href="<?php echo esc_url( $shop_url ); ?>"><?php echo esc_html( pb_t( 'সব পণ্য', 'All products' ) ); ?></a></li>
						<li><a href="<?php echo esc_url( $contact_url ); ?>"><?php echo esc_html( pb_t( 'যোগাযোগ', 'Contact' ) ); ?></a></li>
					</ul>
					<?php
				}
				?>
			</div>

			<div>
				<p class="pb-footer__title"><?php echo esc_html( pb_t( 'নীতিমালা', 'Policies' ) ); ?></p>
				<?php
				if ( has_nav_menu( 'legal' ) ) {
					wp_nav_menu(
						array(
							'theme_location' => 'legal',
							'container'      => false,
							'depth'          => 1,
							'menu_class'     => 'pb-footer__legal',
						)
					);
				} else {
					?>
					<ul>
						<?php foreach ( array( 'privacy' => 'প্রাইভেসি পলিসি', 'return_policy' => 'রিটার্ন ও রিফান্ড', 'terms' => 'শর্তাবলী' ) as $slug => $label ) : ?>
							<?php $page = get_page_by_path( $slug ); ?>
							<?php if ( $page instanceof WP_Post ) : ?>
								<li><a href="<?php echo esc_url( (string) get_permalink( $page ) ); ?>"><?php echo esc_html( $label ); ?></a></li>
							<?php endif; ?>
						<?php endforeach; ?>
					</ul>
					<?php
				}
				?>
				<p class="pb-footer__note"><?php echo esc_html( pb_t( (string) pb_opt( 'footer_note_bn', '' ), (string) pb_opt( 'footer_note_en', '' ) ) ); ?></p>
			</div>
		</div>

		<div class="pb-footer__bottom">
			<span><?php echo esc_html( pb_interpolate( pb_t( (string) pb_opt( 'copyright_bn', '' ), (string) pb_opt( 'copyright_en', '' ) ) ) ); ?></span>
			<span><?php echo esc_html( pb_t( (string) pb_opt( 'free_delivery_bn', '' ), (string) pb_opt( 'free_delivery_en', '' ) ) ); ?></span>
		</div>
	</div>
</footer>

<a class="pb-float" href="<?php echo esc_url( pb_whatsapp_url( pb_t( 'আসসালামু আলাইকুম, পঞ্চবিন্দু থেকে একটি পণ্য নিতে চাই।', 'Hello Panchabindu, I would like to order a product.' ) ) ); ?>" rel="noopener">
	<?php echo pb_icon( 'whatsapp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
	<?php echo esc_html( pb_t( 'হোয়াটসঅ্যাপ', 'WhatsApp' ) ); ?>
</a>

<nav class="pb-bottom-nav" aria-label="<?php echo esc_attr( pb_t( 'দ্রুত লিংক', 'Quick links' ) ); ?>">
	<a href="<?php echo esc_url( home_url( '/' ) ); ?>" <?php echo is_front_page() ? 'aria-current="page"' : ''; ?>>
		<?php echo pb_icon( 'home' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		<?php echo esc_html( pb_t( 'হোম', 'Home' ) ); ?>
	</a>
	<a href="<?php echo esc_url( $shop_url ); ?>" <?php echo ( is_post_type_archive( PB_PRODUCT_TYPE ) || is_tax( PB_PRODUCT_TAX ) || is_singular( PB_PRODUCT_TYPE ) ) ? 'aria-current="page"' : ''; ?>>
		<?php echo pb_icon( 'shop' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		<?php echo esc_html( pb_t( 'কেনাকাটা', 'Shop' ) ); ?>
	</a>
	<a href="<?php echo esc_url( $contact_url ); ?>" <?php echo ( $contact_page instanceof WP_Post && is_page( $contact_page->ID ) ) ? 'aria-current="page"' : ''; ?>>
		<?php echo pb_icon( 'phone' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		<?php echo esc_html( pb_t( 'যোগাযোগ', 'Contact' ) ); ?>
	</a>
	<a href="<?php echo esc_url( pb_whatsapp_url() ); ?>" rel="noopener">
		<?php echo pb_icon( 'whatsapp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		<?php echo esc_html( pb_t( 'হোয়াটসঅ্যাপ', 'WhatsApp' ) ); ?>
	</a>
</nav>

<?php wp_footer(); ?>
</body>
</html>
