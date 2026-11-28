<?php
/**
 * Product catalogue: custom post type, category taxonomy, price helpers.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

/**
 * Post type used for every catalogue item.
 */
const PB_PRODUCT_TYPE = 'pb_product';

/**
 * Taxonomy used for the storefront category chips.
 */
const PB_PRODUCT_TAX = 'pb_product_cat';

/**
 * Register the product post type and its taxonomy.
 */
function pb_register_catalog(): void {
	register_post_type(
		PB_PRODUCT_TYPE,
		array(
			'labels'       => array(
				'name'               => 'পণ্য',
				'singular_name'      => 'পণ্য',
				'add_new'            => 'নতুন পণ্য',
				'add_new_item'       => 'নতুন পণ্য যোগ করুন',
				'edit_item'          => 'পণ্য সম্পাদনা',
				'view_item'          => 'পণ্য দেখুন',
				'search_items'       => 'পণ্য খুঁজুন',
				'not_found'          => 'কোনো পণ্য পাওয়া যায়নি',
				'not_found_in_trash' => 'ট্র্যাশে কোনো পণ্য নেই',
				'all_items'          => 'সব পণ্য',
				'menu_name'          => 'পঞ্চবিন্দু পণ্য',
			),
			'public'       => true,
			'has_archive'  => 'shop',
			'rewrite'      => array( 'slug' => 'product', 'with_front' => false ),
			'menu_icon'    => 'dashicons-store',
			'menu_position' => 5,
			'supports'     => array( 'title', 'editor', 'excerpt', 'thumbnail', 'page-attributes' ),
			'show_in_rest' => true,
			'taxonomies'   => array( PB_PRODUCT_TAX ),
		)
	);

	register_taxonomy(
		PB_PRODUCT_TAX,
		array( PB_PRODUCT_TYPE ),
		array(
			'labels'            => array(
				'name'          => 'পণ্যের ক্যাটাগরি',
				'singular_name' => 'ক্যাটাগরি',
				'add_new_item'  => 'নতুন ক্যাটাগরি',
				'edit_item'     => 'ক্যাটাগরি সম্পাদনা',
				'menu_name'     => 'ক্যাটাগরি',
			),
			'public'            => true,
			'hierarchical'      => true,
			'show_admin_column' => true,
			'show_in_rest'      => true,
			'rewrite'           => array( 'slug' => 'category', 'with_front' => false ),
		)
	);
}
add_action( 'init', 'pb_register_catalog' );

/**
 * Meta fields the theme reads. Keeping the list in one place means the
 * metabox, the seeder and the templates can never drift apart.
 *
 * @return array<string, array{label: string, type: string}>
 */
function pb_product_fields(): array {
	return array(
		'name_en'        => array( 'label' => 'ইংরেজি নাম', 'type' => 'string' ),
		'desc_en'        => array( 'label' => 'ইংরেজি বিবরণ', 'type' => 'string' ),
		'price'          => array( 'label' => 'বিক্রয় মূল্য (৳)', 'type' => 'integer' ),
		'compare_price'  => array( 'label' => 'কাটা দাম (৳)', 'type' => 'integer' ),
		'sku'            => array( 'label' => 'SKU', 'type' => 'string' ),
		'stock'          => array( 'label' => 'স্টক', 'type' => 'integer' ),
		'sold'           => array( 'label' => 'বিক্রি হয়েছে', 'type' => 'integer' ),
		'rating'         => array( 'label' => 'রেটিং (৫-এর মধ্যে)', 'type' => 'number' ),
		'review_count'   => array( 'label' => 'রিভিউ সংখ্যা', 'type' => 'integer' ),
		'free_delivery'  => array( 'label' => 'ফ্রি ডেলিভারি', 'type' => 'boolean' ),
		'sold_out'       => array( 'label' => 'স্টক শেষ', 'type' => 'boolean' ),
		'specs'          => array( 'label' => 'স্পেসিফিকেশন (JSON)', 'type' => 'string' ),
		'variants'       => array( 'label' => 'ভ্যারিয়েন্ট (JSON)', 'type' => 'string' ),
		'images'         => array( 'label' => 'গ্যালারি ছবি (JSON)', 'type' => 'string' ),
	);
}

/**
 * Register the meta so REST, revisions and sanitising all behave.
 */
function pb_register_product_meta(): void {
	foreach ( pb_product_fields() as $key => $field ) {
		register_post_meta(
			PB_PRODUCT_TYPE,
			'_pb_' . $key,
			array(
				'type'              => $field['type'],
				'single'            => true,
				'show_in_rest'      => false,
				'sanitize_callback' => static function ( $value, $meta_key, $object_type ) use ( $field ) {
					switch ( $field['type'] ) {
						case 'integer':
							return (int) $value;
						case 'number':
							return (float) $value;
						case 'boolean':
							return $value ? 1 : 0;
						default:
							return is_string( $value ) ? $value : '';
					}
				},
				'auth_callback'     => static function () {
					return current_user_can( 'edit_posts' );
				},
			)
		);
	}
}
add_action( 'init', 'pb_register_product_meta' );

/**
 * Read one product meta value with a default.
 *
 * @param int   $post_id Product ID.
 * @param string $key     Field key without the `_pb_` prefix.
 * @param mixed  $default Fallback value.
 * @return mixed
 */
function pb_product_meta( int $post_id, string $key, $default = '' ) {
	$value = get_post_meta( $post_id, '_pb_' . $key, true );

	if ( '' === $value || null === $value ) {
		return $default;
	}

	return $value;
}

/**
 * Bangla numerals for prices and counters.
 */
function pb_bn_digits( string $value ): string {
	return str_replace(
		array( '0', '1', '2', '3', '4', '5', '6', '7', '8', '9' ),
		array( '০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯' ),
		$value
	);
}

/**
 * Format an amount the way the storefront does: `৳২,৪৫০`.
 *
 * @param int|float $amount Amount in taka.
 * @param bool      $plain  Skip the currency mark.
 */
function pb_money( $amount, bool $plain = false ): string {
	$value    = (float) $amount;
	$decimals = ( floor( $value ) === $value ) ? 0 : 2;
	$text     = number_format_i18n( $value, $decimals );

	if ( pb_is_en() ) {
		return $plain ? $text : '৳' . $text;
	}

	return $plain ? pb_bn_digits( $text ) : '৳' . pb_bn_digits( $text );
}

/**
 * Plain counter (stock, reviews, years) with locale-appropriate digits.
 *
 * @param int|float $value Count to print.
 */
function pb_number( $value ): string {
	$text = number_format_i18n( (float) $value, 0 );
	return pb_is_en() ? $text : pb_bn_digits( $text );
}

/**
 * Sale price of a product.
 */
function pb_price( int $post_id ): float {
	return (float) pb_product_meta( $post_id, 'price', 0 );
}

/**
 * Struck-through price, 0 when there is no discount.
 */
function pb_compare_price( int $post_id ): float {
	return (float) pb_product_meta( $post_id, 'compare_price', 0 );
}

/**
 * First gallery image URL, falling back to the placeholder in the theme.
 */
function pb_product_image( int $post_id, string $size = 'pb-card' ): string {
	$thumbnail = get_the_post_thumbnail_url( $post_id, $size );
	if ( $thumbnail ) {
		return $thumbnail;
	}

	$gallery = pb_product_gallery( $post_id );
	if ( $gallery ) {
		return $gallery[0];
	}

	return PB_THEME_URI . '/assets/img/product-placeholder.svg';
}

/**
 * Every image for a product: featured image first, then the gallery meta.
 *
 * @return string[]
 */
function pb_product_gallery( int $post_id ): array {
	$images = array();

	$featured = get_the_post_thumbnail_url( $post_id, 'large' );
	if ( $featured ) {
		$images[] = $featured;
	}

	$raw = pb_product_meta( $post_id, 'images', '' );
	if ( is_string( $raw ) && '' !== $raw ) {
		$decoded = json_decode( $raw, true );
		if ( is_array( $decoded ) ) {
			foreach ( $decoded as $url ) {
				if ( is_string( $url ) && '' !== $url && ! in_array( $url, $images, true ) ) {
					$images[] = $url;
				}
			}
		}
	}

	return $images;
}

/**
 * Spec rows (`label` / `value` pairs, language aware).
 *
 * @return array<int, array{label: string, value: string}>
 */
function pb_product_specs( int $post_id ): array {
	$raw     = pb_product_meta( $post_id, 'specs', '' );
	$decoded = is_string( $raw ) && '' !== $raw ? json_decode( $raw, true ) : array();
	$rows    = array();

	if ( ! is_array( $decoded ) ) {
		return $rows;
	}

	foreach ( $decoded as $row ) {
		if ( ! is_array( $row ) ) {
			continue;
		}
		$label = pb_is_en() ? ( $row['label_en'] ?? '' ) : ( $row['label_bn'] ?? '' );
		$value = pb_is_en() ? ( $row['value_en'] ?? '' ) : ( $row['value_bn'] ?? '' );
		if ( '' === $label && '' === $value ) {
			continue;
		}
		$rows[] = array(
			'label' => '' !== $label ? $label : ( $row['label_bn'] ?? '' ),
			'value' => '' !== $value ? $value : ( $row['value_bn'] ?? '' ),
		);
	}

	return $rows;
}

/**
 * Variant rows (same shape the storefront shows under the buy box).
 *
 * @return array<int, array{sku: string, title: string, price: float, compare: float, stock: int}>
 */
function pb_product_variants( int $post_id ): array {
	$raw     = pb_product_meta( $post_id, 'variants', '' );
	$decoded = is_string( $raw ) && '' !== $raw ? json_decode( $raw, true ) : array();
	$rows    = array();

	if ( ! is_array( $decoded ) ) {
		return $rows;
	}

	foreach ( $decoded as $row ) {
		if ( ! is_array( $row ) ) {
			continue;
		}
		$title = pb_is_en() ? ( $row['title_en'] ?? '' ) : ( $row['title_bn'] ?? '' );
		$rows[] = array(
			'sku'     => (string) ( $row['sku'] ?? '' ),
			'title'   => '' !== $title ? $title : (string) ( $row['title_bn'] ?? '' ),
			'price'   => (float) ( $row['price'] ?? 0 ),
			'compare' => (float) ( $row['compare_price'] ?? 0 ),
			'stock'   => (int) ( $row['stock'] ?? 0 ),
		);
	}

	return $rows;
}

/**
 * Product display title in the current language (post title is Bangla).
 */
function pb_product_title( int $post_id ): string {
	if ( pb_is_en() ) {
		$en = (string) pb_product_meta( $post_id, 'name_en', '' );
		if ( '' !== $en ) {
			return $en;
		}
	}
	return get_the_title( $post_id );
}

/**
 * Product description in the current language.
 */
function pb_product_description( int $post_id ): string {
	if ( pb_is_en() ) {
		$en = (string) pb_product_meta( $post_id, 'desc_en', '' );
		if ( '' !== $en ) {
			return $en;
		}
	}
	return get_post_field( 'post_content', $post_id );
}

/**
 * Add a price column to the product list table.
 */
function pb_product_columns( array $columns ): array {
	$inserted = array();

	foreach ( $columns as $key => $label ) {
		$inserted[ $key ] = $label;
		if ( 'title' === $key ) {
			$inserted['pb_price'] = 'মূল্য';
			$inserted['pb_stock'] = 'স্টক';
			$inserted['pb_sku']   = 'SKU';
		}
	}

	return $inserted;
}
add_filter( 'manage_' . PB_PRODUCT_TYPE . '_posts_columns', 'pb_product_columns' );

/**
 * Render the custom columns.
 */
function pb_product_column_content( string $column, int $post_id ): void {
	if ( 'pb_price' === $column ) {
		$compare = pb_compare_price( $post_id );
		echo esc_html( pb_money( pb_price( $post_id ) ) );
		if ( $compare > pb_price( $post_id ) ) {
			echo ' <s>' . esc_html( pb_money( $compare ) ) . '</s>';
		}
		return;
	}

	if ( 'pb_stock' === $column ) {
		$stock = (int) pb_product_meta( $post_id, 'stock', 0 );
		echo esc_html( pb_number( $stock ) );
		return;
	}

	if ( 'pb_sku' === $column ) {
		echo esc_html( (string) pb_product_meta( $post_id, 'sku', '—' ) );
	}
}
add_action( 'manage_' . PB_PRODUCT_TYPE . '_posts_custom_column', 'pb_product_column_content', 10, 2 );
