<?php
/**
 * Single product — gallery, buy box, variants, specs and related items.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();

while ( have_posts() ) :
	the_post();

	$pb_id       = (int) get_the_ID();
	$pb_price    = pb_price( $pb_id );
	$pb_compare  = pb_compare_price( $pb_id );
	$pb_title    = pb_product_title( $pb_id );
	$pb_gallery  = pb_product_gallery( $pb_id );
	$pb_specs    = pb_product_specs( $pb_id );
	$pb_variants = pb_product_variants( $pb_id );
	$pb_stock    = (int) pb_product_meta( $pb_id, 'stock', 0 );
	$pb_sold_out = (bool) pb_product_meta( $pb_id, 'sold_out', false ) || $pb_stock <= 0;
	$pb_sku      = (string) pb_product_meta( $pb_id, 'sku', '' );
	$pb_sold     = (int) pb_product_meta( $pb_id, 'sold', 0 );
	$pb_rating   = (float) pb_product_meta( $pb_id, 'rating', 0 );
	$pb_reviews  = (int) pb_product_meta( $pb_id, 'review_count', 0 );
	$pb_free     = (bool) pb_product_meta( $pb_id, 'free_delivery', false );
	$pb_desc     = pb_product_description( $pb_id );

	$pb_order_text = sprintf(
		/* translators: %s: product name */
		pb_t( 'আসসালামু আলাইকুম, এই পণ্যটি নিতে চাই: %s', 'Hello, I would like to order: %s' ),
		$pb_title
	);
	?>
	<div class="pb-container">
		<nav class="pb-eyebrow" style="padding-block:16px 0;" aria-label="<?php echo esc_attr( pb_t( 'পথ', 'Breadcrumb' ) ); ?>">
			<a href="<?php echo esc_url( home_url( '/' ) ); ?>"><?php echo esc_html( pb_t( 'হোম', 'Home' ) ); ?></a>
			<span aria-hidden="true"> / </span>
			<a href="<?php echo esc_url( pb_shop_url() ); ?>"><?php echo esc_html( pb_t( 'কেনাকাটা', 'Shop' ) ); ?></a>
		</nav>

		<div class="pb-product">
			<div class="pb-gallery" data-pb-gallery>
				<div class="pb-gallery__main">
					<img data-pb-gallery-main src="<?php echo esc_url( $pb_gallery ? $pb_gallery[0] : pb_product_image( $pb_id, 'large' ) ); ?>" alt="<?php echo esc_attr( $pb_title ); ?>" width="900" height="900" />
				</div>

				<?php if ( count( $pb_gallery ) > 1 ) : ?>
					<div class="pb-gallery__thumbs">
						<?php foreach ( $pb_gallery as $pb_index => $pb_url ) : ?>
							<button type="button" data-pb-gallery-thumb="<?php echo esc_url( $pb_url ); ?>" aria-current="<?php echo 0 === $pb_index ? 'true' : 'false'; ?>">
								<img src="<?php echo esc_url( $pb_url ); ?>" alt="" loading="lazy" width="64" height="64" />
							</button>
						<?php endforeach; ?>
					</div>
				<?php endif; ?>
			</div>

			<div class="pb-buybox">
				<h1 class="pb-buybox__title"><?php echo esc_html( $pb_title ); ?></h1>

				<p class="pb-card__meta">
					<?php if ( $pb_sku ) : ?>
						<span><?php echo esc_html( 'SKU: ' . $pb_sku ); ?></span>
					<?php endif; ?>
					<?php if ( $pb_rating > 0 ) : ?>
						<span>★ <?php echo esc_html( pb_t( pb_bn_digits( number_format( $pb_rating, 1 ) ), number_format( $pb_rating, 1 ) ) ); ?>
						<?php if ( $pb_reviews > 0 ) : ?>
							(<?php echo esc_html( pb_number( $pb_reviews ) ); ?>)
						<?php endif; ?>
						</span>
					<?php endif; ?>
					<?php if ( $pb_sold > 0 ) : ?>
						<span><?php echo esc_html( pb_t( pb_number( $pb_sold ) . 'টি বিক্রি হয়েছে', pb_number( $pb_sold ) . ' sold' ) ); ?></span>
					<?php endif; ?>
				</p>

				<div class="pb-buybox__prices">
					<span class="pb-buybox__price"><?php echo esc_html( pb_money( $pb_price ) ); ?></span>
					<?php if ( $pb_compare > $pb_price && $pb_price > 0 ) : ?>
						<span class="pb-buybox__compare"><?php echo esc_html( pb_money( $pb_compare ) ); ?></span>
						<span class="pb-buybox__save">
							<?php
							$pb_save = $pb_compare - $pb_price;
							printf(
								/* translators: %s: amount saved */
								esc_html( pb_t( '%s সাশ্রয়', 'Save %s' ) ),
								esc_html( pb_money( $pb_save ) )
							);
							?>
						</span>
					<?php endif; ?>
				</div>

				<?php if ( ! empty( $pb_variants ) ) : ?>
					<div>
						<p class="pb-eyebrow" style="margin-bottom:6px;"><?php echo esc_html( pb_t( 'যেটা চান বেছে নিন', 'Choose a variant' ) ); ?></p>
						<div class="pb-variants">
							<?php foreach ( $pb_variants as $pb_index => $pb_variant ) : ?>
								<button type="button" class="pb-variant" data-pb-variant data-price="<?php echo esc_attr( (string) $pb_variant['price'] ); ?>" data-selected="<?php echo 0 === $pb_index ? 'true' : 'false'; ?>">
									<span>
										<?php echo esc_html( $pb_variant['title'] ); ?><br />
										<span class="pb-variant__stock">
											<?php echo esc_html( $pb_variant['stock'] > 0 ? pb_t( pb_number( $pb_variant['stock'] ) . 'টি স্টকে আছে', pb_number( $pb_variant['stock'] ) . ' in stock' ) : pb_t( 'স্টক শেষ', 'Out of stock' ) ); ?>
										</span>
									</span>
									<span class="pb-variant__price"><?php echo esc_html( pb_money( $pb_variant['price'] ) ); ?></span>
								</button>
							<?php endforeach; ?>
						</div>
					</div>
				<?php endif; ?>

				<div class="pb-hero__actions">
					<?php if ( $pb_sold_out ) : ?>
						<span class="pb-badge"><?php echo esc_html( pb_t( 'স্টক শেষ — যোগাযোগ করুন', 'Out of stock — contact us' ) ); ?></span>
					<?php else : ?>
						<a class="pb-btn" href="<?php echo esc_url( pb_whatsapp_url( $pb_order_text ) ); ?>" rel="noopener">
							<?php echo pb_icon( 'whatsapp' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
							<?php echo esc_html( pb_t( 'হোয়াটসঅ্যাপে অর্ডার করুন', 'Order on WhatsApp' ) ); ?>
						</a>
					<?php endif; ?>
					<a class="pb-btn pb-btn--ghost" href="<?php echo esc_url( pb_phone_url() ); ?>">
						<?php echo pb_icon( 'phone' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<?php echo esc_html( (string) pb_opt( 'phone', '' ) ); ?>
					</a>
				</div>

				<?php if ( $pb_free ) : ?>
					<p class="pb-note">
						<?php echo pb_icon( 'truck' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<span><?php echo esc_html( pb_t( 'এই পণ্যে ডেলিভারি ফ্রি।', 'Delivery is free for this item.' ) ); ?></span>
					</p>
				<?php else : ?>
					<p class="pb-note">
						<?php echo pb_icon( 'truck' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<span><?php echo esc_html( pb_t( (string) pb_opt( 'free_delivery_bn', '' ), (string) pb_opt( 'free_delivery_en', '' ) ) ); ?></span>
					</p>
				<?php endif; ?>

				<?php if ( '' !== trim( wp_strip_all_tags( $pb_desc ) ) ) : ?>
					<div class="pb-prose" style="max-width:none;padding:0;">
						<?php echo wp_kses_post( wpautop( $pb_desc ) ); ?>
					</div>
				<?php endif; ?>

				<?php if ( ! empty( $pb_specs ) ) : ?>
					<table class="pb-specs">
						<caption class="screen-reader-text"><?php echo esc_html( pb_t( 'স্পেসিফিকেশন', 'Specifications' ) ); ?></caption>
						<tbody>
							<?php foreach ( $pb_specs as $pb_spec ) : ?>
								<tr>
									<th scope="row"><?php echo esc_html( $pb_spec['label'] ); ?></th>
									<td><?php echo esc_html( $pb_spec['value'] ); ?></td>
								</tr>
							<?php endforeach; ?>
						</tbody>
					</table>
				<?php endif; ?>
			</div>
		</div>

		<?php
		$pb_related_cats = wp_get_post_terms( $pb_id, PB_PRODUCT_TAX, array( 'fields' => 'ids' ) );
		$pb_related      = new WP_Query(
			array(
				'post_type'      => PB_PRODUCT_TYPE,
				'posts_per_page' => 3,
				'post__not_in'   => array( $pb_id ),
				'no_found_rows'  => true,
				'tax_query'      => is_array( $pb_related_cats ) && ! empty( $pb_related_cats )
					? array(
						array(
							'taxonomy' => PB_PRODUCT_TAX,
							'field'    => 'term_id',
							'terms'    => $pb_related_cats,
						),
					)
					: array(),
			)
		);
		?>

		<?php if ( $pb_related->have_posts() ) : ?>
			<section class="pb-section">
				<div class="pb-section__head">
					<h2 class="pb-section__title"><?php echo esc_html( pb_t( 'এগুলোও দেখুন', 'You may also like' ) ); ?></h2>
				</div>
				<div class="pb-grid">
					<?php
					while ( $pb_related->have_posts() ) :
						$pb_related->the_post();
						pb_product_card( (int) get_the_ID() );
					endwhile;
					wp_reset_postdata();
					?>
				</div>
			</section>
		<?php endif; ?>
	</div>
	<?php
endwhile;

get_footer();
