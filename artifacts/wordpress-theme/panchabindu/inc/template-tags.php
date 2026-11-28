<?php
/**
 * Template helpers shared by the header, home page, catalogue and footer.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

/**
 * Store name in the current language.
 */
function pb_brand_name(): string {
	return pb_t( (string) pb_opt( 'brand_name_bn', 'পঞ্চবিন্দু' ), (string) pb_opt( 'brand_name_en', 'Panchabindu' ) );
}

/**
 * First letter of the store name — used when no custom logo is uploaded.
 */
function pb_brand_initial(): string {
	$name = (string) pb_opt( 'brand_name_bn', 'পঞ্চবিন্দু' );
	return function_exists( 'mb_substr' ) ? mb_substr( $name, 0, 1 ) : substr( $name, 0, 1 );
}

/**
 * `wa.me` link with an optional prefilled message.
 */
function pb_whatsapp_url( string $text = '' ): string {
	$number = preg_replace( '/\D+/', '', (string) pb_opt( 'whatsapp', '' ) );

	if ( '' === $number ) {
		return home_url( '/' );
	}

	$url = 'https://wa.me/' . $number;

	if ( '' !== $text ) {
		$url .= '?text=' . rawurlencode( $text );
	}

	return $url;
}

/**
 * `tel:` link for the helpline.
 */
function pb_phone_url(): string {
	$phone = preg_replace( '/[^\d+]/', '', (string) pb_opt( 'phone', '' ) );
	return $phone ? 'tel:' . $phone : home_url( '/' );
}

/**
 * Shop archive URL with a safe fallback (never an empty href).
 */
function pb_shop_url(): string {
	$archive = get_post_type_archive_link( PB_PRODUCT_TYPE );

	return $archive ? $archive : home_url( '/' );
}

/**
 * Resolve a path that came from the React storefront (`/shop`, `/contact`, …)
 * to the matching WordPress URL. Keeps imported content free of dead links.
 */
function pb_resolve_href( string $href ): string {
	$href = trim( $href );

	if ( '' === $href ) {
		return '';
	}

	if ( 0 === strpos( $href, '#' ) ) {
		// The storefront scrolls to its catalogue block; in WordPress that is the shop.
		if ( '#unified-catalog' === $href || '#catalog' === $href ) {
			return get_post_type_archive_link( PB_PRODUCT_TYPE ) ?: home_url( '/' );
		}
		return home_url( '/' ) . $href;
	}

	if ( preg_match( '#^(https?:)?//#', $href ) || 0 === strpos( $href, 'mailto:' ) || 0 === strpos( $href, 'tel:' ) ) {
		return $href;
	}

	$path = '/' . ltrim( $href, '/' );
	$path = preg_replace( '/[?#].*$/', '', $path );

	if ( '/' === $path ) {
		return home_url( '/' );
	}

	if ( '/shop' === $path ) {
		$archive = get_post_type_archive_link( PB_PRODUCT_TYPE );
		return $archive ? $archive : home_url( '/' );
	}

	if ( 0 === strpos( $path, '/category/' ) ) {
		$slug = substr( $path, strlen( '/category/' ) );
		$term = get_term_by( 'slug', $slug, PB_PRODUCT_TAX );
		if ( $term instanceof WP_Term ) {
			$link = get_term_link( $term );
			if ( ! is_wp_error( $link ) ) {
				return $link;
			}
		}
		return get_post_type_archive_link( PB_PRODUCT_TYPE ) ?: home_url( '/' );
	}

	$slug = trim( $path, '/' );

	if ( 'order-tracking' === $slug || 'account' === $slug ) {
		$slug = 'contact';
	}

	$page = get_page_by_path( $slug );

	if ( $page instanceof WP_Post ) {
		return get_permalink( $page );
	}

	$product = get_page_by_path( $slug, OBJECT, PB_PRODUCT_TYPE );

	if ( $product instanceof WP_Post ) {
		return get_permalink( $product );
	}

	return home_url( '/' );
}

/**
 * Enabled homepage sections, sorted by the order field.
 *
 * @return array<int, array<string, mixed>>
 */
function pb_visible_sections(): array {
	$rows = (array) pb_opt( 'sections', array() );

	$rows = array_values(
		array_filter(
			$rows,
			static function ( $row ) {
				return is_array( $row ) && ! empty( $row['enabled'] ) && ! empty( $row['type'] );
			}
		)
	);

	usort(
		$rows,
		static function ( $a, $b ) {
			return ( (int) $a['order'] ) <=> ( (int) $b['order'] );
		}
	);

	return $rows;
}

/**
 * Title of a homepage section in the current language, with a Bangla fallback.
 */
function pb_section_title( array $row ): string {
	$type = (string) ( $row['type'] ?? '' );

	$fallback = array(
		'hero'              => 'হিরো ব্যানার',
		'trust_strip'       => 'আস্থার প্রতীক',
		'categories'        => 'জনপ্রিয় ক্যাটাগরি',
		'featured_products' => 'ফিচার্ড পণ্যসমূহ',
		'promo_banner'      => 'ক্যাম্পেইন অফার',
		'new_arrivals'      => 'নতুন আগমন',
		'best_sellers'      => 'সবচেয়ে বেশি বিক্রিত',
	);

	$bn = (string) ( $row['title_bn'] ?? '' );
	$en = (string) ( $row['title_en'] ?? '' );

	if ( '' === $bn && isset( $fallback[ $type ] ) ) {
		$bn = $fallback[ $type ];
	}

	return pb_t( $bn, $en );
}

/**
 * Query products for the home page rails.
 *
 * @param string $mode Either `featured`, `new` or `best`.
 * @param int    $limit How many products to show.
 * @return WP_Query
 */
function pb_products_query( string $mode = 'new', int $limit = 4 ): WP_Query {
	$args = array(
		'post_type'           => PB_PRODUCT_TYPE,
		'posts_per_page'      => $limit,
		'ignore_sticky_posts' => true,
		'no_found_rows'       => true,
	);

	if ( 'featured' === $mode ) {
		$args['meta_query'] = array(
			array(
				'key'   => '_pb_featured',
				'value' => '1',
			),
		);
	} elseif ( 'best' === $mode ) {
		$args['meta_key'] = '_pb_sold';
		$args['orderby']  = 'meta_value_num';
		$args['order']    = 'DESC';
	} else {
		$args['orderby'] = 'date';
		$args['order']   = 'DESC';
	}

	$query = new WP_Query( $args );

	if ( 'featured' === $mode && ! $query->have_posts() ) {
		$args['meta_key'] = '_pb_featured';
		$args['orderby']  = 'meta_value_num';
		$args['order']    = 'DESC';
		$query            = new WP_Query( $args );
	}

	return $query;
}

/**
 * Category name in the current language. The Bangla name is the term name,
 * the English one lives in the `_pb_name_en` term meta.
 *
 * @param WP_Term $term Term object.
 */
function pb_term_name( WP_Term $term ): string {
	$en = (string) get_term_meta( $term->term_id, '_pb_name_en', true );

	if ( pb_is_en() && '' !== $en ) {
		return $en;
	}

	return $term->name;
}

/**
 * Print a single product card.
 */
function pb_product_card( int $post_id ): void {
	$price   = pb_price( $post_id );
	$compare = pb_compare_price( $post_id );
	$sold    = (int) pb_product_meta( $post_id, 'sold', 0 );
	$rating  = (float) pb_product_meta( $post_id, 'rating', 0 );
	$reviews = (int) pb_product_meta( $post_id, 'review_count', 0 );
	$free    = (bool) pb_product_meta( $post_id, 'free_delivery', false );
	$out     = (bool) pb_product_meta( $post_id, 'sold_out', false );
	?>
	<article class="pb-card">
		<a class="pb-card__media" href="<?php echo esc_url( (string) get_permalink( $post_id ) ); ?>" aria-hidden="true" tabindex="-1">
			<div class="pb-card__flags">
				<?php if ( $out ) : ?>
					<span class="pb-badge">স্টক শেষ</span>
				<?php elseif ( $free ) : ?>
					<span class="pb-badge pb-badge--accent">ফ্রি ডেলিভারি</span>
				<?php endif; ?>
				<?php if ( $compare > $price && $price > 0 ) : ?>
					<span class="pb-badge pb-badge--terracotta">
						<?php
						$percent = (int) round( ( ( $compare - $price ) / $compare ) * 100 );
						echo esc_html( pb_t( pb_number( $percent ) . '% ছাড়', $percent . '% off' ) );
						?>
					</span>
				<?php endif; ?>
			</div>
			<img src="<?php echo esc_url( pb_product_image( $post_id ) ); ?>" alt="" loading="lazy" decoding="async" width="640" height="640" />
		</a>
		<div class="pb-card__body">
			<h3 class="pb-card__title">
				<a href="<?php echo esc_url( (string) get_permalink( $post_id ) ); ?>"><?php echo esc_html( pb_product_title( $post_id ) ); ?></a>
			</h3>
			<p class="pb-card__meta">
				<?php if ( $rating > 0 ) : ?>
					★ <?php echo esc_html( pb_t( pb_bn_digits( number_format( $rating, 1 ) ), number_format( $rating, 1 ) ) ); ?>
					<?php if ( $reviews > 0 ) : ?>
						(<?php echo esc_html( pb_number( $reviews ) ); ?>)
					<?php endif; ?>
				<?php endif; ?>
				<?php if ( $sold > 0 ) : ?>
					· <?php echo esc_html( pb_t( pb_number( $sold ) . 'টি বিক্রি', pb_number( $sold ) . ' sold' ) ); ?>
				<?php endif; ?>
			</p>
			<p class="pb-card__prices">
				<span class="pb-card__price"><?php echo esc_html( pb_money( $price ) ); ?></span>
				<?php if ( $compare > $price && $price > 0 ) : ?>
					<span class="pb-card__compare"><?php echo esc_html( pb_money( $compare ) ); ?></span>
				<?php endif; ?>
			</p>
		</div>
	</article>
	<?php
}

/**
 * Product category chips used by the shop and category archives.
 */
function pb_category_chips(): void {
	$terms = get_terms(
		array(
			'taxonomy'   => PB_PRODUCT_TAX,
			'hide_empty' => true,
		)
	);

	if ( is_wp_error( $terms ) || empty( $terms ) ) {
		return;
	}

	$archive   = get_post_type_archive_link( PB_PRODUCT_TYPE );
	$current   = is_tax( PB_PRODUCT_TAX ) ? get_queried_object_id() : 0;
	$shop_url  = $archive ? $archive : home_url( '/' );

	echo '<nav class="pb-chips" aria-label="' . esc_attr( pb_t( 'পণ্যের ক্যাটাগরি', 'Product categories' ) ) . '">';
	printf(
		'<a href="%1$s" %2$s>%3$s</a>',
		esc_url( $shop_url ),
		is_post_type_archive( PB_PRODUCT_TYPE ) ? 'aria-current="true"' : '',
		esc_html( pb_t( 'সব পণ্য', 'All products' ) )
	);

	foreach ( $terms as $term ) {
		$link = get_term_link( $term );
		if ( is_wp_error( $link ) ) {
			continue;
		}
		printf(
			'<a href="%1$s" %2$s>%3$s</a>',
			esc_url( $link ),
			(int) $current === (int) $term->term_id ? 'aria-current="true"' : '',
			esc_html( pb_term_name( $term ) )
		);
	}

	echo '</nav>';
}

/**
 * Pagination, styled like the rest of the theme.
 */
function pb_pagination(): void {
	$links = paginate_links(
		array(
			'type'      => 'array',
			'prev_text' => '←',
			'next_text' => '→',
		)
	);

	if ( empty( $links ) ) {
		return;
	}

	echo '<nav class="pb-pagination" aria-label="' . esc_attr( pb_t( 'পৃষ্ঠা', 'Pages' ) ) . '">';
	foreach ( $links as $link ) {
		echo wp_kses_post( $link );
	}
	echo '</nav>';
}

/**
 * Fallback menu: shop, categories, about and contact pages.
 */
function pb_fallback_menu(): void {
	$items = array();
	$shop  = get_post_type_archive_link( PB_PRODUCT_TYPE );

	if ( $shop ) {
		$items[] = array( 'label' => pb_t( 'কেনাকাটা', 'Shop' ), 'url' => $shop );
	}

	foreach ( array( 'about', 'contact' ) as $slug ) {
		$page = get_page_by_path( $slug );
		if ( $page instanceof WP_Post ) {
			$items[] = array(
				'label' => pb_t( get_the_title( $page ), ucfirst( $slug ) ),
				'url'   => get_permalink( $page ),
			);
		}
	}

	if ( empty( $items ) ) {
		$items[] = array( 'label' => pb_t( 'হোম', 'Home' ), 'url' => home_url( '/' ) );
	}

	echo '<ul>';
	foreach ( $items as $item ) {
		printf( '<li><a href="%1$s">%2$s</a></li>', esc_url( $item['url'] ), esc_html( $item['label'] ) );
	}
	echo '</ul>';
}

/**
 * Resolve a theme-relative media path (or keep an absolute URL).
 */
function pb_media_url( string $src ): string {
	$src = trim( $src );

	if ( '' === $src ) {
		return PB_THEME_URI . '/assets/img/product-placeholder.svg';
	}

	if ( preg_match( '#^(https?:)?//#', $src ) || 0 === strpos( $src, 'data:' ) ) {
		return $src;
	}

	return PB_THEME_URI . '/' . ltrim( $src, '/' );
}

/**
 * Inline SVG icon set — no icon font, no extra requests.
 *
 * @param string $name  Icon key.
 * @param string $class Optional CSS class.
 */
function pb_icon( string $name, string $class = '' ): string {
	$icons = array(
		'search'      => '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
		'menu'        => '<path d="M4 7h16M4 12h16M4 17h16"/>',
		'close'       => '<path d="M6 6l12 12M18 6 6 18"/>',
		'whatsapp'    => '<path d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3Z"/><path d="M9 8.9c.3-.5.7-.6 1-.6.3 0 .5.1.6.5l.5 1.1c.1.2 0 .4-.1.6l-.4.4c-.1.2-.2.3 0 .6.4.6 1.1 1.3 1.8 1.6.3.1.4.1.6-.1l.4-.5c.2-.2.4-.2.6-.1l1.2.5c.3.1.4.3.4.5 0 .5-.4 1.2-.9 1.5-.5.3-1.2.3-2.1-.1-1.4-.5-2.9-2-3.4-3.4-.3-.8-.3-1.4 0-1.9Z"/>',
		'home'        => '<path d="m4 11 8-7 8 7"/><path d="M6 10v9h12v-9"/>',
		'shop'        => '<path d="M4 8h16l-1.2 11H5.2L4 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
		'phone'       => '<path d="M6 3h3l2 5-2 1.5a10 10 0 0 0 5 5L15.5 12l5 2v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4 5.2 2 2 0 0 1 6 3Z"/>',
		'arrow-left'  => '<path d="M15 6l-6 6 6 6"/>',
		'arrow-right' => '<path d="M9 6l6 6-6 6"/>',
		'truck'       => '<path d="M3 7h11v8H3z"/><path d="M14 10h4l3 3v2h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
		'shield'      => '<path d="M12 3l7 3v5c0 4.2-2.9 7.8-7 9-4.1-1.2-7-4.8-7-9V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
		'coin'        => '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10h5M9.5 14h5"/>',
	);

	if ( ! isset( $icons[ $name ] ) ) {
		return '';
	}

	return sprintf(
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" class="%1$s">%2$s</svg>',
		esc_attr( $class ),
		$icons[ $name ]
	);
}

/**
 * Interpolate `{year}` and `{brand}` in the footer copy.
 */
function pb_interpolate( string $text ): string {
	return str_replace(
		array( '{year}', '{brand}' ),
		array( (string) wp_date( 'Y' ), pb_brand_name() ),
		$text
	);
}
