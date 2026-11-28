<?php
/**
 * One-click content import.
 *
 * Reads `data/catalog.json` (exported from the Panchabindu storefront) and
 * creates categories, products, pages, menus and the theme settings. The run is
 * idempotent: rows are keyed by slug, so pressing the button twice updates
 * instead of duplicating.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

/**
 * Load the bundled catalogue.
 *
 * @return array<string, mixed>
 */
function pb_theme_catalog(): array {
	static $catalog = null;

	if ( null !== $catalog ) {
		return $catalog;
	}

	$path = PB_THEME_DIR . '/data/catalog.json';

	if ( ! file_exists( $path ) ) {
		$catalog = array();
		return $catalog;
	}

	$raw     = file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
	$decoded = json_decode( (string) $raw, true );
	$catalog = is_array( $decoded ) ? $decoded : array();

	return $catalog;
}

/**
 * Handle the "আমার সাইটের ডেটা বসান" button.
 */
function pb_handle_seed_request(): void {
	if ( ! is_user_logged_in() || ! current_user_can( 'manage_options' ) ) {
		wp_die( esc_html( 'এই কাজটি করার অনুমতি নেই।' ), 403 );
	}

	check_admin_referer( 'pb_seed_content', 'pb_seed_nonce' );

	$result = pb_seed_content();

	set_transient( 'pb_seed_notice', $result['message'], 60 );
	wp_safe_redirect( admin_url( 'themes.php?page=panchabindu-settings' ) );
	exit;
}
add_action( 'admin_post_pb_seed_content', 'pb_handle_seed_request' );

/**
 * Import everything from the bundled catalogue.
 *
 * @return array{message: string, created: array<string, int>}
 */
function pb_seed_content(): array {
	$catalog = pb_theme_catalog();

	if ( empty( $catalog ) ) {
		return array(
			'message' => 'data/catalog.json পাওয়া যায়নি বা ভাঙা — কিছুই বসানো হয়নি।',
			'created' => array(),
		);
	}

	$counts = array(
		'categories' => 0,
		'products'   => 0,
		'pages'      => 0,
		'images'     => 0,
	);

	if ( ! empty( $catalog['categories'] ) && is_array( $catalog['categories'] ) ) {
		foreach ( $catalog['categories'] as $category ) {
			if ( pb_seed_category( $category ) ) {
				++$counts['categories'];
			}
		}
	}

	// Settings first: the contact page copies the phone, address and hours.
	pb_seed_settings( $catalog );

	if ( ! empty( $catalog['products'] ) && is_array( $catalog['products'] ) ) {
		foreach ( $catalog['products'] as $product ) {
			$outcome = pb_seed_product( $product );
			if ( $outcome['saved'] ) {
				++$counts['products'];
			}
			$counts['images'] += $outcome['images'];
		}
	}

	if ( ! empty( $catalog['pages'] ) && is_array( $catalog['pages'] ) ) {
		foreach ( $catalog['pages'] as $page ) {
			if ( pb_seed_page( $page ) ) {
				++$counts['pages'];
			}
		}
	}

	$home_id = pb_seed_home_page();
	if ( $home_id ) {
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', $home_id );
	}

	pb_seed_menus();

	flush_rewrite_rules( false );

	return array(
		'message' => sprintf(
			'কনটেন্ট বসানো হয়েছে — %1$s ক্যাটাগরি, %2$s পণ্য, %3$s পেজ, %4$s ছবি। মেনু ও সেটিংসও হালনাগাদ হয়েছে।',
			pb_number( $counts['categories'] ),
			pb_number( $counts['products'] ),
			pb_number( $counts['pages'] ),
			pb_number( $counts['images'] )
		),
		'created' => $counts,
	);
}

/**
 * Create or update one product category.
 *
 * @param array<string, mixed> $category Row from the catalogue.
 */
function pb_seed_category( array $category ): bool {
	$slug = isset( $category['slug'] ) ? sanitize_title( (string) $category['slug'] ) : '';
	$name = isset( $category['name_bn'] ) ? (string) $category['name_bn'] : '';

	if ( '' === $slug || '' === $name ) {
		return false;
	}

	$existing = get_term_by( 'slug', $slug, PB_PRODUCT_TAX );

	if ( $existing instanceof WP_Term ) {
		wp_update_term(
			$existing->term_id,
			PB_PRODUCT_TAX,
			array(
				'name'        => $name,
				'description' => (string) ( $category['description_bn'] ?? '' ),
			)
		);
		$term_id = $existing->term_id;
	} else {
		$created = wp_insert_term(
			$name,
			PB_PRODUCT_TAX,
			array(
				'slug'        => $slug,
				'description' => (string) ( $category['description_bn'] ?? '' ),
			)
		);

		if ( is_wp_error( $created ) ) {
			return false;
		}

		$term_id = (int) $created['term_id'];
	}

	update_term_meta( $term_id, '_pb_name_en', (string) ( $category['name_en'] ?? '' ) );
	update_term_meta( $term_id, '_pb_desc_bn', (string) ( $category['description_bn'] ?? '' ) );
	update_term_meta( $term_id, '_pb_desc_en', (string) ( $category['description_en'] ?? '' ) );

	return true;
}

/**
 * Create or update one product.
 *
 * @param array<string, mixed> $product Row from the catalogue.
 * @return array{saved: bool, images: int}
 */
function pb_seed_product( array $product ): array {
	$slug = isset( $product['slug'] ) ? sanitize_title( (string) $product['slug'] ) : '';
	$name = isset( $product['name_bn'] ) ? (string) $product['name_bn'] : '';

	if ( '' === $slug || '' === $name ) {
		return array( 'saved' => false, 'images' => 0 );
	}

	$existing = get_page_by_path( $slug, OBJECT, PB_PRODUCT_TYPE );

	$postarr = array(
		'post_type'    => PB_PRODUCT_TYPE,
		'post_status'  => 'publish',
		'post_title'   => $name,
		'post_name'    => $slug,
		'post_content' => wp_kses_post( (string) ( $product['description_bn'] ?? '' ) ),
		'post_excerpt' => wp_trim_words( (string) ( $product['description_bn'] ?? '' ), 28 ),
	);

	if ( $existing instanceof WP_Post ) {
		$postarr['ID'] = $existing->ID;
		$post_id       = wp_update_post( $postarr, true );
	} else {
		$post_id = wp_insert_post( $postarr, true );
	}

	if ( is_wp_error( $post_id ) || ! $post_id ) {
		return array( 'saved' => false, 'images' => 0 );
	}

	$meta = array(
		'name_en'       => (string) ( $product['name_en'] ?? '' ),
		'desc_en'       => (string) ( $product['description_en'] ?? '' ),
		'price'         => (int) ( $product['price'] ?? 0 ),
		'compare_price' => (int) ( $product['compare_price'] ?? 0 ),
		'sku'           => (string) ( $product['sku'] ?? '' ),
		'stock'         => (int) ( $product['stock'] ?? 0 ),
		'sold'          => (int) ( $product['sold'] ?? 0 ),
		'rating'        => (float) ( $product['rating'] ?? 0 ),
		'review_count'  => (int) ( $product['review_count'] ?? 0 ),
		'free_delivery' => ! empty( $product['free_delivery'] ) ? 1 : 0,
		'sold_out'      => ( (int) ( $product['stock'] ?? 0 ) ) <= 0 ? 1 : 0,
		'featured'      => ! empty( $product['featured'] ) ? 1 : 0,
		'specs'         => wp_json_encode( $product['specs'] ?? array() ),
		'variants'      => wp_json_encode( $product['variants'] ?? array() ),
		'images'        => wp_json_encode( $product['images'] ?? array() ),
	);

	foreach ( $meta as $key => $value ) {
		update_post_meta( (int) $post_id, '_pb_' . $key, $value );
	}

	if ( ! empty( $product['category_slug'] ) ) {
		$term = get_term_by( 'slug', sanitize_title( (string) $product['category_slug'] ), PB_PRODUCT_TAX );
		if ( $term instanceof WP_Term ) {
			wp_set_object_terms( (int) $post_id, array( (int) $term->term_id ), PB_PRODUCT_TAX, false );
		}
	}

	$images = 0;

	if ( ! has_post_thumbnail( (int) $post_id ) && ! empty( $product['images'] ) && is_array( $product['images'] ) ) {
		$first = (string) reset( $product['images'] );
		if ( '' !== $first && pb_sideload_allowed() ) {
			$attachment = pb_sideload_image( $first, (int) $post_id, $name );
			if ( $attachment ) {
				set_post_thumbnail( (int) $post_id, $attachment );
				$images = 1;
			}
		}
	}

	return array( 'saved' => true, 'images' => $images );
}

/**
 * Whether this run may download remote product photos.
 */
function pb_sideload_allowed(): bool {
	static $downloads = 0;

	$limit = (int) apply_filters( 'panchabindu_seed_image_limit', 12 );

	if ( ! pb_opt( 'sideload_images' ) || $downloads >= $limit ) {
		return false;
	}

	return true;
}

/**
 * Download one remote image into the media library.
 *
 * @return int Attachment ID, 0 on failure.
 */
function pb_sideload_image( string $url, int $post_id, string $title ): int {
	if ( ! preg_match( '#^https?://#i', $url ) ) {
		return 0;
	}

	if ( ! function_exists( 'media_sideload_image' ) ) {
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';
	}

	$attachment = media_sideload_image( $url, $post_id, $title, 'id' );

	if ( is_wp_error( $attachment ) ) {
		return 0;
	}

	return (int) $attachment;
}

/**
 * Create or update a page from the catalogue.
 *
 * @param array<string, mixed> $page Page row.
 */
function pb_seed_page( array $page ): bool {
	$slug  = isset( $page['slug'] ) ? sanitize_title( (string) $page['slug'] ) : '';
	$title = isset( $page['title_bn'] ) ? (string) $page['title_bn'] : '';

	if ( '' === $slug || '' === $title ) {
		return false;
	}

	$html_bn = pb_page_blocks( $page, 'bn' );
	$html_en = pb_page_blocks( $page, 'en' );

	$existing = get_page_by_path( $slug, OBJECT, 'page' );

	$postarr = array(
		'post_type'    => 'page',
		'post_status'  => 'publish',
		'post_title'   => $title,
		'post_name'    => $slug,
		'post_content' => $html_bn,
	);

	if ( $existing instanceof WP_Post ) {
		$postarr['ID'] = $existing->ID;
		$result        = wp_update_post( $postarr, true );
	} else {
		$result = wp_insert_post( $postarr, true );
	}

	if ( is_wp_error( $result ) || ! $result ) {
		return false;
	}

	update_post_meta( (int) $result, '_pb_title_en', (string) ( $page['title_en'] ?? '' ) );
	update_post_meta( (int) $result, '_pb_content_en', $html_en );
	update_post_meta( (int) $result, '_pb_contact_page', ! empty( $page['contact_page'] ) ? 1 : 0 );

	return true;
}

/**
 * Build the page body from the catalogue blocks, including the contact cards.
 *
 * @param array<string, mixed> $page Page row.
 * @param string               $lang `bn` or `en`.
 */
function pb_page_blocks( array $page, string $lang ): string {
	$blocks = 'bn' === $lang ? ( $page['blocks_bn'] ?? array() ) : ( $page['blocks_en'] ?? array() );

	if ( ! is_array( $blocks ) ) {
		return '';
	}

	$html = '';

	foreach ( $blocks as $index => $block ) {
		$text = trim( (string) $block );

		if ( '' === $text ) {
			continue;
		}

		if ( 1 === $index && ! empty( $page['story_title_bn'] ) && 'about' === ( $page['slug'] ?? '' ) ) {
			$story_title = 'bn' === $lang ? (string) $page['story_title_bn'] : (string) ( $page['story_title_en'] ?? '' );
			$html       .= '<h2>' . esc_html( $story_title ) . '</h2>';
		}

		$html .= '<p>' . esc_html( $text ) . '</p>';
	}

	if ( ! empty( $page['contact_page'] ) ) {
		$html .= pb_contact_cards_html( $lang );
	}

	return $html;
}

/**
 * Address / helpline / email cards plus the WhatsApp button.
 *
 * @param string $lang `bn` or `en`.
 */
function pb_contact_cards_html( string $lang = 'bn' ): string {
	$is_en   = 'en' === $lang;
	$address = $is_en ? pb_opt( 'address_en', '' ) : pb_opt( 'address_bn', '' );
	$hours   = $is_en ? pb_opt( 'hours_en', '' ) : pb_opt( 'hours_bn', '' );

	$cards = array(
		array(
			'title' => $is_en ? 'Helpline' : 'হেল্পলাইন',
			'value' => (string) pb_opt( 'phone', '' ),
		),
		array(
			'title' => $is_en ? 'Email' : 'ইমেইল',
			'value' => (string) pb_opt( 'email', '' ),
		),
		array(
			'title' => $is_en ? 'Warehouse' : 'ওয়্যারহাউস',
			'value' => (string) $address,
		),
		array(
			'title' => $is_en ? 'Opening hours' : 'খোলার সময়',
			'value' => (string) $hours,
		),
	);

	$html = '<div class="pb-contact-grid">';

	foreach ( $cards as $card ) {
		$html .= sprintf(
			'<div class="pb-contact-card"><h3>%1$s</h3><p>%2$s</p></div>',
			esc_html( $card['title'] ),
			esc_html( $card['value'] )
		);
	}

	$html .= '</div>';

	$html .= sprintf(
		'<p><a class="pb-btn" href="%1$s" rel="noopener">%2$s</a></p>',
		esc_url( pb_whatsapp_url( $is_en ? 'Hello Panchabindu, I need help with an order.' : 'আসসালামু আলাইকুম, পঞ্চবিন্দু থেকে একটি পণ্য নিতে চাই।' ) ),
		esc_html( $is_en ? 'Chat on WhatsApp' : 'হোয়াটসঅ্যাপে কথা বলুন' )
	);

	return $html;
}

/**
 * The static front page (front-page.php renders the sections).
 */
function pb_seed_home_page(): int {
	$existing = get_page_by_path( 'home', OBJECT, 'page' );

	if ( $existing instanceof WP_Post ) {
		return (int) $existing->ID;
	}

	$created = wp_insert_post(
		array(
			'post_type'    => 'page',
			'post_status'  => 'publish',
			'post_title'   => 'হোম',
			'post_name'    => 'home',
			'post_content' => '',
		),
		true
	);

	return is_wp_error( $created ) ? 0 : (int) $created;
}

/**
 * Push the catalogue values into the theme settings.
 *
 * @param array<string, mixed> $catalog Full catalogue.
 */
function pb_seed_settings( array $catalog ): void {
	$current = get_option( 'pb_settings', array() );
	$current = is_array( $current ) ? $current : array();
	$brand   = $catalog['brand'] ?? array();
	$promo   = $catalog['promo'] ?? array();
	$notice  = $catalog['announcement'] ?? array();
	$store   = $catalog['storefront'] ?? array();

	$patch = array(
		'brand_name_bn'        => (string) ( $brand['name_bn'] ?? '' ),
		'brand_name_en'        => (string) ( $brand['name_en'] ?? '' ),
		'tagline_bn'           => (string) ( $brand['tagline_bn'] ?? '' ),
		'tagline_en'           => (string) ( $brand['tagline_en'] ?? '' ),
		'phone'                => (string) ( $brand['phone'] ?? '' ),
		'email'                => (string) ( $brand['email'] ?? '' ),
		'whatsapp'             => (string) ( $brand['whatsapp'] ?? '' ),
		'address_bn'           => (string) ( $brand['address_bn'] ?? '' ),
		'address_en'           => (string) ( $brand['address_en'] ?? '' ),
		'hours_bn'             => (string) ( $brand['hours_bn'] ?? '' ),
		'hours_en'             => (string) ( $brand['hours_en'] ?? '' ),
		'accent'               => (string) ( $brand['accent'] ?? '#1B4332' ),
		'announcement_enabled' => ! empty( $notice['enabled'] ) ? '1' : '',
		'announcement_bn'      => (string) ( $notice['text_bn'] ?? '' ),
		'announcement_en'      => (string) ( $notice['text_en'] ?? '' ),
		'promo_enabled'        => ! empty( $promo['enabled'] ) ? '1' : '',
		'promo_title_bn'       => (string) ( $promo['title_bn'] ?? '' ),
		'promo_title_en'       => (string) ( $promo['title_en'] ?? '' ),
		'promo_code'           => (string) ( $promo['code'] ?? '' ),
		'promo_label_bn'       => (string) ( $promo['label_bn'] ?? '' ),
		'promo_label_en'       => (string) ( $promo['label_en'] ?? '' ),
		'collection_title_bn'  => (string) ( $store['collection_title_bn'] ?? '' ),
		'collection_title_en'  => (string) ( $store['collection_title_en'] ?? '' ),
		'collection_desc_bn'   => (string) ( $store['collection_subtitle_bn'] ?? '' ),
		'collection_desc_en'   => (string) ( $store['collection_subtitle_en'] ?? '' ),
		'copyright_bn'         => (string) ( $store['copyright_bn'] ?? '' ),
		'copyright_en'         => (string) ( $store['copyright_en'] ?? '' ),
		'footer_note_bn'       => (string) ( $store['footer_note_bn'] ?? '' ),
		'footer_note_en'       => (string) ( $store['footer_note_en'] ?? '' ),
	);

	if ( ! empty( $catalog['hero'] ) && is_array( $catalog['hero'] ) ) {
		$patch['hero'] = $catalog['hero'];
	}

	if ( ! empty( $catalog['trust'] ) && is_array( $catalog['trust'] ) ) {
		$patch['trust'] = $catalog['trust'];
	}

	if ( ! empty( $catalog['sections'] ) && is_array( $catalog['sections'] ) ) {
		$patch['sections'] = array_map(
			static function ( $row ) {
				return array(
					'type'     => (string) ( $row['type'] ?? '' ),
					'enabled'  => ! empty( $row['enabled'] ) ? '1' : '',
					'order'    => (int) ( $row['order'] ?? 0 ),
					'title_bn' => (string) ( $row['title_bn'] ?? '' ),
					'title_en' => (string) ( $row['title_en'] ?? '' ),
				);
			},
			$catalog['sections']
		);
	}

	$merged = array_merge( $current, array_filter( $patch, static fn( $value ) => ! ( is_string( $value ) && '' === $value ) ) );

	update_option( 'pb_settings', $merged );
}

/**
 * Build the primary, footer and legal menus.
 */
function pb_seed_menus(): void {
	$primary = pb_seed_menu(
		'প্রধান মেনু',
		array(
			array( 'label' => 'হোম', 'url' => home_url( '/' ) ),
			array( 'label' => 'কেনাকাটা', 'url' => pb_shop_url() ),
			array( 'label' => 'আমাদের পরিচিতি', 'slug' => 'about' ),
			array( 'label' => 'যোগাযোগ', 'slug' => 'contact' ),
		)
	);

	$footer = pb_seed_menu(
		'ফুটারের লিংক',
		array(
			array( 'label' => 'সব পণ্য', 'url' => pb_shop_url() ),
			array( 'label' => 'আমাদের পরিচিতি', 'slug' => 'about' ),
			array( 'label' => 'যোগাযোগ', 'slug' => 'contact' ),
			array( 'label' => 'প্রাইভেসি পলিসি', 'slug' => 'privacy' ),
		)
	);

	$legal = pb_seed_menu(
		'নীতিমালা',
		array(
			array( 'label' => 'প্রাইভেসি পলিসি', 'slug' => 'privacy' ),
			array( 'label' => 'রিটার্ন ও রিফান্ড', 'slug' => 'return_policy' ),
			array( 'label' => 'শর্তাবলী', 'slug' => 'terms' ),
		)
	);

	$locations = get_theme_mod( 'nav_menu_locations', array() );

	if ( $primary ) {
		$locations['primary'] = $primary;
	}
	if ( $footer ) {
		$locations['footer'] = $footer;
	}
	if ( $legal ) {
		$locations['legal'] = $legal;
	}

	set_theme_mod( 'nav_menu_locations', $locations );
}

/**
 * Create a menu (or append the missing items to an existing one).
 *
 * @param string                             $name  Menu name.
 * @param array<int, array<string, string>>  $items Item definitions.
 * @return int Menu ID, 0 on failure.
 */
function pb_seed_menu( string $name, array $items ): int {
	$menu = wp_get_nav_menu_object( $name );

	if ( $menu instanceof WP_Term ) {
		$menu_id = (int) $menu->term_id;
	} else {
		$created = wp_create_nav_menu( $name );
		if ( is_wp_error( $created ) ) {
			return 0;
		}
		$menu_id = (int) $created;
	}

	$existing = wp_get_nav_menu_items( $menu_id );
	$known    = array( 'page' => array(), 'url' => array() );

	if ( is_array( $existing ) ) {
		foreach ( $existing as $item ) {
			if ( 'post_type' === $item->type ) {
				$known['page'][] = (int) $item->object_id;
			} else {
				$known['url'][] = (string) $item->url;
			}
		}
	}

	foreach ( $items as $item ) {
		$args = array(
			'menu-item-title'  => $item['label'],
			'menu-item-status' => 'publish',
		);

		$already_there = false;

		if ( ! empty( $item['slug'] ) ) {
			$page = get_page_by_path( $item['slug'], OBJECT, 'page' );
			if ( $page instanceof WP_Post ) {
				$args['menu-item-object']    = 'page';
				$args['menu-item-object-id'] = (int) $page->ID;
				$args['menu-item-type']      = 'post_type';
				$already_there               = in_array( (int) $page->ID, $known['page'], true );
			} else {
				continue;
			}
		} else {
			$args['menu-item-url']  = (string) ( $item['url'] ?? home_url( '/' ) );
			$args['menu-item-type'] = 'custom';
			$already_there          = in_array( $args['menu-item-url'], $known['url'], true );
		}

		if ( $already_there ) {
			continue;
		}

		wp_update_nav_menu_item( $menu_id, 0, $args );
	}

	return $menu_id;
}

/**
 * WP-CLI shortcut: `wp panchabindu seed`.
 */
if ( defined( 'WP_CLI' ) && WP_CLI ) {
	WP_CLI::add_command(
		'panchabindu seed',
		static function () {
			$result = pb_seed_content();
			WP_CLI::success( $result['message'] );
		}
	);
}
