<?php
/**
 * Header: announcement bar, sticky header, search drawer and mobile menu.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;
?>
<!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
	<meta charset="<?php bloginfo( 'charset' ); ?>" />
	<meta name="viewport" content="width=device-width, initial-scale=1" />
	<?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>

<a class="pb-skip screen-reader-text" href="#pb-main"><?php echo esc_html( pb_t( 'মূল কনটেন্টে যান', 'Skip to content' ) ); ?></a>

<?php if ( pb_opt( 'announcement_enabled' ) ) : ?>
	<?php
	$announcement = pb_t( (string) pb_opt( 'announcement_bn', '' ), (string) pb_opt( 'announcement_en', '' ) );
	?>
	<?php if ( '' !== trim( $announcement ) ) : ?>
		<div class="pb-announce"><?php echo esc_html( $announcement ); ?></div>
	<?php endif; ?>
<?php endif; ?>

<header class="pb-header">
	<div class="pb-container">
		<div class="pb-header__row">
			<a class="pb-brand" href="<?php echo esc_url( home_url( '/' ) ); ?>" aria-label="<?php echo esc_attr( pb_brand_name() ); ?>">
				<?php
				$logo = (int) get_theme_mod( 'custom_logo' );
				if ( $logo ) {
					echo wp_get_attachment_image( $logo, 'thumbnail', false, array( 'class' => 'pb-brand__logo', 'alt' => pb_brand_name() ) );
				} else {
					printf( '<span class="pb-brand__mark" aria-hidden="true">%s</span>', esc_html( pb_brand_initial() ) );
				}
				?>
				<span class="pb-brand__text">
					<span class="pb-brand__name"><?php echo esc_html( pb_brand_name() ); ?></span>
					<span class="pb-brand__tagline"><?php echo esc_html( pb_t( (string) pb_opt( 'tagline_bn', '' ), (string) pb_opt( 'tagline_en', '' ) ) ); ?></span>
				</span>
			</a>

			<nav class="pb-nav" aria-label="<?php echo esc_attr( pb_t( 'প্রধান মেনু', 'Main menu' ) ); ?>">
				<?php
				wp_nav_menu(
					array(
						'theme_location' => 'primary',
						'container'      => false,
						'depth'          => 1,
						'fallback_cb'    => 'pb_fallback_menu',
					)
				);
				?>
			</nav>

			<div class="pb-header__actions">
				<button type="button" class="pb-icon-btn" data-pb-search-toggle aria-expanded="false" aria-controls="pb-search">
					<?php echo pb_icon( 'search' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<span class="screen-reader-text"><?php echo esc_html( pb_t( 'সার্চ', 'Search' ) ); ?></span>
				</button>

				<span class="pb-lang" role="group" aria-label="<?php echo esc_attr( pb_t( 'ভাষা', 'Language' ) ); ?>">
					<a href="<?php echo esc_url( pb_lang_url( 'bn' ) ); ?>" aria-current="<?php echo pb_is_en() ? 'false' : 'true'; ?>">বাংলা</a>
					<a href="<?php echo esc_url( pb_lang_url( 'en' ) ); ?>" aria-current="<?php echo pb_is_en() ? 'true' : 'false'; ?>">EN</a>
				</span>

				<button type="button" class="pb-icon-btn pb-menu-btn" data-pb-menu-open aria-expanded="false" aria-controls="pb-drawer">
					<?php echo pb_icon( 'menu' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<span class="screen-reader-text"><?php echo esc_html( pb_t( 'মেনু খুলুন', 'Open menu' ) ); ?></span>
				</button>
			</div>
		</div>

		<div class="pb-search" id="pb-search" data-open="false">
			<form role="search" method="get" action="<?php echo esc_url( home_url( '/' ) ); ?>">
				<label class="screen-reader-text" for="pb-search-input"><?php echo esc_html( pb_t( 'পণ্য খুঁজুন', 'Search products' ) ); ?></label>
				<input id="pb-search-input" type="search" name="s" value="<?php echo esc_attr( get_search_query() ); ?>" placeholder="<?php echo esc_attr( pb_t( 'পণ্য বা ক্যাটাগরি খুঁজুন…', 'Search products or categories…' ) ); ?>" />
				<input type="hidden" name="post_type" value="<?php echo esc_attr( PB_PRODUCT_TYPE ); ?>" />
				<button type="submit" class="pb-btn">
					<?php echo pb_icon( 'search' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					<?php echo esc_html( pb_t( 'খুঁজুন', 'Search' ) ); ?>
				</button>
			</form>
		</div>
	</div>
</header>

<div class="pb-drawer" id="pb-drawer" data-open="false" role="dialog" aria-modal="true" aria-label="<?php echo esc_attr( pb_t( 'মেনু', 'Menu' ) ); ?>">
	<button type="button" class="pb-drawer__scrim" data-pb-menu-close aria-label="<?php echo esc_attr( pb_t( 'মেনু বন্ধ করুন', 'Close menu' ) ); ?>"></button>
	<div class="pb-drawer__panel">
		<div class="pb-drawer__head">
			<strong><?php echo esc_html( pb_brand_name() ); ?></strong>
			<button type="button" class="pb-icon-btn" data-pb-menu-close>
				<?php echo pb_icon( 'close' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<span class="screen-reader-text"><?php echo esc_html( pb_t( 'মেনু বন্ধ করুন', 'Close menu' ) ); ?></span>
			</button>
		</div>

		<?php
		wp_nav_menu(
			array(
				'theme_location' => 'primary',
				'container'      => false,
				'depth'          => 1,
				'fallback_cb'    => 'pb_fallback_menu',
			)
		);
		?>

		<div>
			<p class="pb-eyebrow"><?php echo esc_html( pb_t( 'যোগাযোগ', 'Contact' ) ); ?></p>
			<p style="margin:0 0 8px;">
				<a href="<?php echo esc_url( pb_phone_url() ); ?>"><?php echo esc_html( (string) pb_opt( 'phone', '' ) ); ?></a>
			</p>
			<a class="pb-btn pb-btn--block" href="<?php echo esc_url( pb_whatsapp_url() ); ?>" rel="noopener">
				<?php echo pb_icon( 'whatsapp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<?php echo esc_html( pb_t( 'হোয়াটসঅ্যাপ', 'WhatsApp' ) ); ?>
			</a>
		</div>
	</div>
</div>

<main id="pb-main">
