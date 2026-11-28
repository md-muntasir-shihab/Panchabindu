<?php
/**
 * Hero carousel — auto-rotates every `hero_rotate_seconds` (admin setting).
 *
 * Each banner has two independent links: the button (`cta_href`) and the photo
 * itself (`image_href`), exactly like the storefront admin.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

$pb_banners = (array) pb_opt( 'hero', array() );
$pb_banners = array_values(
	array_filter(
		$pb_banners,
		static function ( $banner ) {
			return is_array( $banner ) && ( '' !== trim( (string) ( $banner['title_bn'] ?? '' ) ) || '' !== trim( (string) ( $banner['image'] ?? '' ) ) );
		}
	)
);

if ( empty( $pb_banners ) ) {
	return;
}

$pb_total = count( $pb_banners );
?>
<section class="pb-hero" id="hero" aria-label="<?php echo esc_attr( pb_t( 'হিরো ব্যানার', 'Hero banners' ) ); ?>" data-pb-hero>
	<div class="pb-container">
		<div class="pb-hero__card">
			<div class="pb-hero__copy">
				<div class="pb-hero__copies">
					<?php foreach ( $pb_banners as $pb_index => $pb_banner ) : ?>
						<?php
						$pb_active = 0 === $pb_index;
						$pb_badge  = trim( pb_t( (string) ( $pb_banner['badge_bn'] ?? '' ), (string) ( $pb_banner['badge_en'] ?? '' ) ) );
						$pb_title  = pb_t( (string) ( $pb_banner['title_bn'] ?? '' ), (string) ( $pb_banner['title_en'] ?? '' ) );
						$pb_sub    = pb_t( (string) ( $pb_banner['subtitle_bn'] ?? '' ), (string) ( $pb_banner['subtitle_en'] ?? '' ) );
						$pb_label  = pb_t( (string) ( $pb_banner['cta_label_bn'] ?? '' ), (string) ( $pb_banner['cta_label_en'] ?? '' ) );
						$pb_cta    = pb_resolve_href( (string) ( $pb_banner['cta_href'] ?? '' ) );
						?>
						<div class="pb-hero__copy-slide" data-pb-hero-copy data-active="<?php echo $pb_active ? 'true' : 'false'; ?>">
							<?php if ( '' !== $pb_badge ) : ?>
								<span class="pb-badge pb-badge--accent"><?php echo esc_html( $pb_badge ); ?></span>
							<?php endif; ?>

							<?php if ( 0 === $pb_index ) : ?>
								<h1 class="pb-hero__title"><?php echo esc_html( $pb_title ); ?></h1>
							<?php else : ?>
								<h2 class="pb-hero__title"><?php echo esc_html( $pb_title ); ?></h2>
							<?php endif; ?>

							<?php if ( '' !== trim( $pb_sub ) ) : ?>
								<p class="pb-hero__subtitle"><?php echo esc_html( $pb_sub ); ?></p>
							<?php endif; ?>

							<?php if ( '' !== trim( $pb_label ) && '' !== $pb_cta ) : ?>
								<div class="pb-hero__actions">
									<a class="pb-btn" href="<?php echo esc_url( $pb_cta ); ?>"><?php echo esc_html( $pb_label ); ?></a>
								</div>
							<?php endif; ?>
						</div>
					<?php endforeach; ?>
				</div>

				<?php if ( $pb_total > 1 ) : ?>
					<p class="pb-hero__counter" data-pb-hero-counter>
						<?php echo esc_html( pb_number( 1 ) . ' / ' . pb_number( $pb_total ) ); ?>
					</p>
				<?php endif; ?>
			</div>

			<div class="pb-hero__media">
				<?php foreach ( $pb_banners as $pb_index => $pb_banner ) : ?>
					<?php
					$pb_active   = 0 === $pb_index;
					$pb_image    = pb_media_url( (string) ( $pb_banner['image'] ?? '' ) );
					$pb_alt      = pb_t( (string) ( $pb_banner['title_bn'] ?? '' ), (string) ( $pb_banner['title_en'] ?? '' ) );
					$pb_image_to = pb_resolve_href( (string) ( $pb_banner['image_href'] ?? '' ) );
					?>
					<div class="pb-hero__slide" data-pb-hero-slide data-active="<?php echo $pb_active ? 'true' : 'false'; ?>">
						<?php if ( '' !== $pb_image_to ) : ?>
							<a href="<?php echo esc_url( $pb_image_to ); ?>" aria-label="<?php echo esc_attr( $pb_alt ); ?>" tabindex="<?php echo $pb_active ? '0' : '-1'; ?>">
								<img src="<?php echo esc_url( $pb_image ); ?>" alt="<?php echo $pb_active ? esc_attr( $pb_alt ) : ''; ?>" <?php echo $pb_active ? 'fetchpriority="high"' : 'loading="lazy"'; ?> decoding="async" width="1376" height="768" />
							</a>
						<?php else : ?>
							<img src="<?php echo esc_url( $pb_image ); ?>" alt="<?php echo $pb_active ? esc_attr( $pb_alt ) : ''; ?>" <?php echo $pb_active ? 'fetchpriority="high"' : 'loading="lazy"'; ?> decoding="async" width="1376" height="768" />
						<?php endif; ?>
					</div>
				<?php endforeach; ?>

				<?php if ( $pb_total > 1 ) : ?>
					<button type="button" class="pb-hero__arrow pb-hero__arrow--prev" data-pb-hero-prev aria-label="<?php echo esc_attr( pb_t( 'আগের ব্যানার', 'Previous banner' ) ); ?>">
						<?php echo pb_icon( 'arrow-left' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					</button>
					<button type="button" class="pb-hero__arrow pb-hero__arrow--next" data-pb-hero-next aria-label="<?php echo esc_attr( pb_t( 'পরের ব্যানার', 'Next banner' ) ); ?>">
						<?php echo pb_icon( 'arrow-right' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					</button>

					<div class="pb-hero__dots" role="tablist" aria-label="<?php echo esc_attr( pb_t( 'ব্যানার নির্বাচন', 'Choose a banner' ) ); ?>">
						<?php for ( $pb_i = 0; $pb_i < $pb_total; $pb_i++ ) : ?>
							<button
								type="button"
								role="tab"
								data-pb-hero-dot="<?php echo esc_attr( (string) $pb_i ); ?>"
								data-active="<?php echo 0 === $pb_i ? 'true' : 'false'; ?>"
								aria-selected="<?php echo 0 === $pb_i ? 'true' : 'false'; ?>"
								aria-label="<?php echo esc_attr( pb_t( 'ব্যানার ' . pb_number( $pb_i + 1 ), 'Banner ' . ( $pb_i + 1 ) ) ); ?>"
							></button>
						<?php endfor; ?>
					</div>
				<?php endif; ?>
			</div>
		</div>
	</div>
</section>
