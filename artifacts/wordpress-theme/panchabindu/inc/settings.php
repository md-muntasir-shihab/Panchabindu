<?php
/**
 * Theme settings: brand, hero banners, homepage sections and the seed button.
 *
 * All options live in a single option (`pb_settings`) so a site can be copied
 * by exporting one row, and so the seeder can write the whole set atomically.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

/**
 * Sections the homepage can show, in the order the storefront uses.
 *
 * @return array<string, string> Section type => Bangla label.
 */
function pb_home_sections(): array {
	return array(
		'hero'              => 'হিরো ব্যানার',
		'trust_strip'       => 'সেবার তথ্য',
		'categories'        => 'ক্যাটাগরি',
		'featured_products' => 'ফিচার্ড পণ্য',
		'promo_banner'      => 'কুপন ব্যানার',
		'new_arrivals'      => 'নতুন আগমন',
		'best_sellers'      => 'সবচেয়ে বেশি বিক্রিত',
	);
}

/**
 * Default settings — the same values the React storefront ships with.
 */
function pb_default_settings(): array {
	return array(
		'brand_name_bn'        => 'পঞ্চবিন্দু',
		'brand_name_en'        => 'Panchabindu',
		'tagline_bn'           => 'বাংলাদেশের প্রিমিয়াম মাল্টি-ভেন্ডর কনসাইনমেন্ট স্টোর',
		'tagline_en'           => "Bangladesh's premium multi-vendor consignment store",
		'phone'                => '01711002233',
		'email'                => 'support@panchabindu.bd',
		'whatsapp'             => '8801711002233',
		'address_bn'           => 'প্লট ১২, রোড ৪/এ, ধানমন্ডি আ/এ, ঢাকা-১২০৯',
		'address_en'           => 'Plot 12, Road 4/A, Dhanmondi R/A, Dhaka-1209',
		'hours_bn'             => 'সকাল ৯টা – রাত ১০টা (প্রতিদিন)',
		'hours_en'             => '9 AM – 10 PM Everyday',
		'accent'               => '#1B4332',
		'announcement_enabled' => '1',
		'announcement_bn'      => 'সারা দেশে ক্যাশ অন ডেলিভারি · ৳১,৫০০+ অর্ডারে ফ্রি ডেলিভারি',
		'announcement_en'      => 'Cash on delivery nationwide · Free delivery over BDT 1,500',
		'hero_rotate_seconds'  => 3,
		'hero'                 => array(
			array(
				'image'        => 'assets/img/hero-1.jpg',
				'title_bn'     => 'ঐতিহ্যবাহী তাঁত ও প্রিমিয়াম লাইফস্টাইল কালেকশন',
				'title_en'     => 'Authentic Handloom & Premium Lifestyle Collection',
				'subtitle_bn'  => 'দেশের সেরা কারিগর ও ভেরিফাইড সাপ্লায়ারদের থেকে সরাসরি কনসাইনমেন্ট কিউসি করা পণ্য। ৳১,৫০০+ অর্ডারে ফ্রি ডেলিভারি।',
				'subtitle_en'  => 'Direct QC-verified consignment products from top artisans across Bangladesh. Free delivery on orders over BDT 1,500.',
				'badge_bn'     => 'নতুন কালেকশন',
				'badge_en'     => 'New collection',
				'cta_label_bn' => 'কালেকশন দেখুন',
				'cta_label_en' => 'Explore collection',
				'cta_href'     => '',
				'image_href'   => '',
			),
			array(
				'image'        => 'assets/img/hero-2.jpg',
				'title_bn'     => 'প্রতিটি সুতোয় বাংলার ঐতিহ্য',
				'title_en'     => 'Heritage in Every Thread',
				'subtitle_bn'  => 'রূপগঞ্জ ও নারায়ণগঞ্জের দক্ষ তাঁতিদের হাতে বোনা জামদানি — সরাসরি কারিগরের কাছ থেকে, মাঝখানে কোনো দালাল নেই।',
				'subtitle_en'  => 'Jamdani woven by master weavers of Rupganj and Narayanganj — straight from the loom, with no middlemen in between.',
				'badge_bn'     => 'কারিগরের হাতের কাজ',
				'badge_en'     => 'Artisan made',
				'cta_label_bn' => 'তাঁতের কালেকশন',
				'cta_label_en' => 'Shop handloom',
				'cta_href'     => '',
				'image_href'   => '',
			),
			array(
				'image'        => 'assets/img/hero-3.jpg',
				'title_bn'     => 'ঘরে আনুন খাঁটি বাংলার স্বাদ',
				'title_en'     => 'Bring Home the Real Taste of Bengal',
				'subtitle_bn'  => 'সুন্দরবনের খাঁটি মধু, হাতে গড়া পিতলের প্রদীপ আর চামড়ার মানিব্যাগ — যাচাই করা কারিগরি, সারা দেশে ডেলিভারি।',
				'subtitle_en'  => 'Pure Sundarban honey, hand-cast brass lamps and full-grain leather — QC-checked, delivered across all 64 districts.',
				'badge_bn'     => 'প্রিমিয়াম লাইফস্টাইল',
				'badge_en'     => 'Premium lifestyle',
				'cta_label_bn' => 'কালেকশন দেখুন',
				'cta_label_en' => 'Explore collection',
				'cta_href'     => '',
				'image_href'   => '',
			),
		),
		'trust'                => array(
			array(
				'title_bn' => 'ক্যাশ অন ডেলিভারি সুবিধা',
				'title_en' => 'Cash on Delivery Nationwide',
				'desc_bn'  => 'পণ্য হাতে পেয়ে যাচাই করে মূল্য পরিশোধ করুন',
				'desc_en'  => 'Inspect your parcel upon delivery before paying',
			),
			array(
				'title_bn' => '৭ দিনের সহজ রিটার্ন নীতি',
				'title_en' => '7-Day Easy Return Policy',
				'desc_bn'  => 'ত্রুটিপূর্ণ পণ্যে বিনা খরচে দ্রুত রিটার্ন ও এক্সচেঞ্জ',
				'desc_en'  => 'Hassle-free return for any defective item within 7 days',
			),
			array(
				'title_bn' => '১০০% কিউসি যাচাইকৃত পণ্য',
				'title_en' => '100% QC Verified',
				'desc_bn'  => 'প্রতিটি পণ্য ওয়্যারহাউসে যাচাই করার পর পাঠানো হয়',
				'desc_en'  => 'Every product is inspected at our warehouse before dispatch',
			),
		),
		'promo_enabled'        => '1',
		'promo_title_bn'       => 'বিশেষ উৎসব ছাড় — কোড EID10 ব্যবহারে ১০% ডিসকাউন্ট (সর্বোচ্চ ৳৩০০)',
		'promo_title_en'       => 'Festive offer — use code EID10 for 10% off (up to BDT 300)',
		'promo_code'           => 'EID10',
		'promo_label_bn'       => '১০% ছাড়',
		'promo_label_en'       => '10% OFF',
		'sections'             => array(
			array( 'type' => 'hero', 'enabled' => '1', 'order' => 1, 'title_bn' => 'হিরো ব্যানার', 'title_en' => 'Hero banner' ),
			array( 'type' => 'trust_strip', 'enabled' => '1', 'order' => 2, 'title_bn' => 'আস্থার প্রতীক', 'title_en' => 'Trust guarantees' ),
			array( 'type' => 'categories', 'enabled' => '1', 'order' => 3, 'title_bn' => 'জনপ্রিয় ক্যাটাগরি', 'title_en' => 'Shop by category' ),
			array( 'type' => 'featured_products', 'enabled' => '1', 'order' => 4, 'title_bn' => 'ফিচার্ড পণ্যসমূহ', 'title_en' => 'Featured products' ),
			array( 'type' => 'promo_banner', 'enabled' => '1', 'order' => 5, 'title_bn' => 'ক্যাম্পেইন অফার', 'title_en' => 'Campaign offer' ),
			array( 'type' => 'new_arrivals', 'enabled' => '1', 'order' => 6, 'title_bn' => 'নতুন আগমন', 'title_en' => 'New arrivals' ),
			array( 'type' => 'best_sellers', 'enabled' => '1', 'order' => 7, 'title_bn' => 'সবচেয়ে বেশি বিক্রিত', 'title_en' => 'Best sellers' ),
		),
		'collection_title_bn'  => 'নির্বাচিত পণ্যসম্ভার',
		'collection_title_en'  => 'Considered essentials',
		'collection_desc_bn'   => 'আপনার পছন্দের পণ্য খুঁজে নিন।',
		'collection_desc_en'   => 'Discover something worth bringing home.',
		'footer_note_bn'       => '',
		'footer_note_en'       => '',
		'copyright_bn'         => '© {year} {brand}। সর্বস্বত্ব সংরক্ষিত।',
		'copyright_en'         => '© {year} {brand}. All rights reserved.',
		'free_delivery_bn'     => '৳১,৫০০+ অর্ডারে ফ্রি ডেলিভারি',
		'free_delivery_en'     => 'Free delivery over BDT 1,500',
		'sideload_images'      => '1',
	);
}

/**
 * Read one setting (defaults merged in).
 *
 * @param string $key      Setting key.
 * @param mixed  $fallback Fallback when the key is missing.
 * @return mixed
 */
function pb_opt( string $key, $fallback = null ) {
	$stored   = get_option( 'pb_settings', array() );
	$settings = array_merge( pb_default_settings(), is_array( $stored ) ? $stored : array() );

	if ( ! array_key_exists( $key, $settings ) ) {
		return $fallback;
	}

	return $settings[ $key ];
}

/**
 * Register the option.
 */
function pb_register_settings(): void {
	register_setting(
		'pb_settings_group',
		'pb_settings',
		array(
			'type'              => 'array',
			'sanitize_callback' => 'pb_sanitize_settings',
			'default'           => pb_default_settings(),
		)
	);
}
add_action( 'admin_init', 'pb_register_settings' );

/**
 * Sanitise the whole option tree.
 *
 * @param mixed $input Raw submitted values.
 * @return array
 */
function pb_sanitize_settings( $input ): array {
	$defaults = pb_default_settings();
	$input    = is_array( $input ) ? $input : array();
	$clean    = array();

	$text_keys = array(
		'brand_name_bn', 'brand_name_en', 'tagline_bn', 'tagline_en',
		'phone', 'email', 'whatsapp', 'address_bn', 'address_en', 'hours_bn', 'hours_en',
		'announcement_bn', 'announcement_en',
		'promo_title_bn', 'promo_title_en', 'promo_code', 'promo_label_bn', 'promo_label_en',
		'collection_title_bn', 'collection_title_en', 'collection_desc_bn', 'collection_desc_en',
		'footer_note_bn', 'footer_note_en', 'copyright_bn', 'copyright_en',
		'free_delivery_bn', 'free_delivery_en',
	);

	foreach ( $text_keys as $key ) {
		$clean[ $key ] = isset( $input[ $key ] ) ? sanitize_text_field( (string) $input[ $key ] ) : $defaults[ $key ];
	}

	$clean['email'] = sanitize_email( $clean['email'] );

	$accent          = isset( $input['accent'] ) ? sanitize_hex_color( (string) $input['accent'] ) : '';
	$clean['accent'] = $accent ? $accent : $defaults['accent'];

	$clean['announcement_enabled'] = empty( $input['announcement_enabled'] ) ? '' : '1';
	$clean['promo_enabled']        = empty( $input['promo_enabled'] ) ? '' : '1';
	$clean['sideload_images']      = empty( $input['sideload_images'] ) ? '' : '1';

	$seconds                        = isset( $input['hero_rotate_seconds'] ) ? (int) $input['hero_rotate_seconds'] : 3;
	$clean['hero_rotate_seconds']   = max( 2, min( 15, $seconds ) );

	$hero_fields = array( 'image', 'title_bn', 'title_en', 'subtitle_bn', 'subtitle_en', 'badge_bn', 'badge_en', 'cta_label_bn', 'cta_label_en', 'cta_href', 'image_href' );
	$clean['hero'] = array();

	foreach ( (array) ( $input['hero'] ?? array() ) as $row ) {
		if ( ! is_array( $row ) ) {
			continue;
		}

		$banner = array();
		foreach ( $hero_fields as $field ) {
			$value = isset( $row[ $field ] ) ? trim( (string) $row[ $field ] ) : '';

			if ( 'image' === $field && '' !== $value && ! preg_match( '#^(https?:)?//#i', $value ) ) {
				// Bundled banners live at `assets/img/hero-1.jpg` inside the theme.
				$banner[ $field ] = sanitize_text_field( $value );
			} elseif ( in_array( $field, array( 'cta_href', 'image_href', 'image' ), true ) ) {
				$banner[ $field ] = esc_url_raw( $value );
			} else {
				$banner[ $field ] = sanitize_text_field( $value );
			}
		}

		if ( '' === $banner['title_bn'] && '' === $banner['title_en'] && '' === $banner['image'] ) {
			continue;
		}

		$clean['hero'][] = $banner;
	}

	if ( empty( $clean['hero'] ) ) {
		$clean['hero'] = $defaults['hero'];
	}

	$clean['trust'] = array();

	foreach ( (array) ( $input['trust'] ?? array() ) as $row ) {
		if ( ! is_array( $row ) ) {
			continue;
		}

		$item = array(
			'title_bn' => isset( $row['title_bn'] ) ? sanitize_text_field( (string) $row['title_bn'] ) : '',
			'title_en' => isset( $row['title_en'] ) ? sanitize_text_field( (string) $row['title_en'] ) : '',
			'desc_bn'  => isset( $row['desc_bn'] ) ? sanitize_text_field( (string) $row['desc_bn'] ) : '',
			'desc_en'  => isset( $row['desc_en'] ) ? sanitize_text_field( (string) $row['desc_en'] ) : '',
		);

		if ( '' === $item['title_bn'] && '' === $item['title_en'] ) {
			continue;
		}

		$clean['trust'][] = $item;
	}

	if ( empty( $clean['trust'] ) ) {
		$clean['trust'] = $defaults['trust'];
	}

	$valid_sections = array_keys( pb_home_sections() );
	$clean['sections'] = array();
	$submitted_sections = (array) ( $input['sections'] ?? array() );

	foreach ( $submitted_sections as $type => $row ) {
		if ( ! in_array( $type, $valid_sections, true ) || ! is_array( $row ) ) {
			continue;
		}

		$clean['sections'][] = array(
			'type'     => $type,
			'enabled'  => empty( $row['enabled'] ) ? '' : '1',
			'order'    => isset( $row['order'] ) ? max( 0, min( 99, (int) $row['order'] ) ) : 0,
			'title_bn' => isset( $row['title_bn'] ) ? sanitize_text_field( (string) $row['title_bn'] ) : '',
			'title_en' => isset( $row['title_en'] ) ? sanitize_text_field( (string) $row['title_en'] ) : '',
		);
	}

	if ( empty( $clean['sections'] ) ) {
		$clean['sections'] = $defaults['sections'];
	}

	return $clean;
}

/**
 * Settings page under Appearance.
 */
function pb_settings_menu(): void {
	add_theme_page(
		'পঞ্চবিন্দু সেটিংস',
		'পঞ্চবিন্দু সেটিংস',
		'manage_options',
		'panchabindu-settings',
		'pb_render_settings_page'
	);
}
add_action( 'admin_menu', 'pb_settings_menu' );

/**
 * Inline admin styles/scripts for the settings screen.
 */
function pb_settings_admin_assets( string $hook ): void {
	if ( 'appearance_page_panchabindu-settings' !== $hook ) {
		return;
	}

	wp_enqueue_media();
	wp_enqueue_script( 'pb-admin', PB_THEME_URI . '/assets/js/admin.js', array( 'jquery' ), PB_THEME_VERSION, true );
	wp_enqueue_style( 'pb-admin-style', get_stylesheet_uri(), array(), PB_THEME_VERSION );
}
add_action( 'admin_enqueue_scripts', 'pb_settings_admin_assets' );

/**
 * Small helper for the settings form.
 */
function pb_field_name( string $path ): string {
	return 'pb_settings[' . $path . ']';
}

/**
 * Print a text field row.
 */
function pb_text_row( string $key, string $label, string $type = 'text', string $hint = '' ): void {
	$value = pb_default_settings()[ $key ] ?? '';
	$stored = get_option( 'pb_settings', array() );
	if ( is_array( $stored ) && isset( $stored[ $key ] ) ) {
		$value = $stored[ $key ];
	}

	printf(
		'<tr><th scope="row"><label for="pb-%1$s">%2$s</label></th><td><input type="%3$s" id="pb-%1$s" class="regular-text" name="%4$s" value="%5$s" />%6$s</td></tr>',
		esc_attr( $key ),
		esc_html( $label ),
		esc_attr( $type ),
		esc_attr( pb_field_name( $key ) ),
		esc_attr( (string) $value ),
		$hint ? '<p class="description">' . esc_html( $hint ) . '</p>' : ''
	);
}

/**
 * Render one hero banner row (also used as the JS template).
 *
 * @param int   $index Row index; `__i__` for the template.
 * @param array $row   Row values.
 */
function pb_hero_row( $index, array $row = array() ): void {
	$fields = array(
		'image'        => array( 'ছবি (URL বা মিডিয়া)', 'text' ),
		'badge_bn'     => array( 'ব্যাজ (বাংলা)', 'text' ),
		'badge_en'     => array( 'ব্যাজ (English)', 'text' ),
		'title_bn'     => array( 'শিরোনাম (বাংলা)', 'text' ),
		'title_en'     => array( 'শিরোনাম (English)', 'text' ),
		'subtitle_bn'  => array( 'উপশিরোনাম (বাংলা)', 'textarea' ),
		'subtitle_en'  => array( 'উপশিরোনাম (English)', 'textarea' ),
		'cta_label_bn' => array( 'বাটনের লেখা (বাংলা)', 'text' ),
		'cta_label_en' => array( 'বাটনের লেখা (English)', 'text' ),
		'cta_href'     => array( 'বাটনের লিংক', 'text' ),
		'image_href'   => array( 'ছবিতে ক্লিক করলে যাবে', 'text' ),
	);

	echo '<div class="pb-repeat__row" data-pb-row>';
	echo '<div class="pb-repeat__head"><strong>ব্যানার</strong><button type="button" class="button-link-delete" data-pb-remove>সরান</button></div>';
	echo '<div class="pb-repeat__grid">';

	foreach ( $fields as $field => list( $label, $control ) ) {
		$name  = sprintf( 'pb_settings[hero][%s][%s]', $index, $field );
		$value = (string) ( $row[ $field ] ?? '' );
		$id    = 'pb-hero-' . $index . '-' . $field;

		printf( '<p class="pb-repeat__field"><label for="%1$s">%2$s</label>', esc_attr( $id ), esc_html( $label ) );

		if ( 'textarea' === $control ) {
			printf(
				'<textarea id="%1$s" rows="2" class="widefat" name="%2$s">%3$s</textarea>',
				esc_attr( $id ),
				esc_attr( $name ),
				esc_textarea( $value )
			);
		} else {
			printf(
				'<input type="text" id="%1$s" class="widefat" name="%2$s" value="%3$s" />',
				esc_attr( $id ),
				esc_attr( $name ),
				esc_attr( $value )
			);
		}

		if ( 'image' === $field ) {
			printf(
				'<button type="button" class="button" data-pb-media="%s">ছবি বাছুন</button>',
				esc_attr( $id )
			);
		}

		echo '</p>';
	}

	echo '</div></div>';
}

/**
 * Render one trust row.
 *
 * @param int   $index Row index.
 * @param array $row   Row values.
 */
function pb_trust_row( $index, array $row = array() ): void {
	$fields = array(
		'title_bn' => 'শিরোনাম (বাংলা)',
		'title_en' => 'শিরোনাম (English)',
		'desc_bn'  => 'বিবরণ (বাংলা)',
		'desc_en'  => 'বিবরণ (English)',
	);

	echo '<div class="pb-repeat__row" data-pb-row>';
	echo '<div class="pb-repeat__head"><strong>সেবার তথ্য</strong><button type="button" class="button-link-delete" data-pb-remove>সরান</button></div>';
	echo '<div class="pb-repeat__grid">';

	foreach ( $fields as $field => $label ) {
		$name  = sprintf( 'pb_settings[trust][%s][%s]', $index, $field );
		$value = (string) ( $row[ $field ] ?? '' );
		$id    = 'pb-trust-' . $index . '-' . $field;

		printf(
			'<p class="pb-repeat__field"><label for="%1$s">%2$s</label><input type="text" id="%1$s" class="widefat" name="%3$s" value="%4$s" /></p>',
			esc_attr( $id ),
			esc_html( $label ),
			esc_attr( $name ),
			esc_attr( $value )
		);
	}

	echo '</div></div>';
}

/**
 * The settings screen.
 */
function pb_render_settings_page(): void {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}

	$settings = array_merge( pb_default_settings(), (array) get_option( 'pb_settings', array() ) );
	$hero     = is_array( $settings['hero'] ) ? $settings['hero'] : array();
	$trust    = is_array( $settings['trust'] ) ? $settings['trust'] : array();
	$sections = is_array( $settings['sections'] ) ? $settings['sections'] : array();
	$notice   = get_transient( 'pb_seed_notice' );

	if ( $notice ) {
		delete_transient( 'pb_seed_notice' );
		printf( '<div class="notice notice-success is-dismissible"><p>%s</p></div>', esc_html( (string) $notice ) );
	}

	echo '<div class="wrap pb-settings">';
	echo '<h1>পঞ্চবিন্দু সেটিংস</h1>';
	echo '<p class="description">ব্র্যান্ড, হিরো ব্যানার, হোমপেজের সেকশন আর ফুটার — সব এক জায়গায়। ডিজাইন টোকেন (রং/ফন্ট) বদলালেও কিছুই ভাঙবে না।</p>';

	echo '<form method="post" action="options.php">';
	settings_fields( 'pb_settings_group' );

	echo '<h2 class="title">ব্র্যান্ড ও যোগাযোগ</h2>';
	echo '<table class="form-table" role="presentation"><tbody>';
	pb_text_row( 'brand_name_bn', 'স্টোরের নাম (বাংলা)' );
	pb_text_row( 'brand_name_en', 'স্টোরের নাম (English)' );
	pb_text_row( 'tagline_bn', 'ট্যাগলাইন (বাংলা)' );
	pb_text_row( 'tagline_en', 'ট্যাগলাইন (English)' );
	pb_text_row( 'phone', 'হেল্পলাইন ফোন' );
	pb_text_row( 'email', 'ইমেইল', 'email' );
	pb_text_row( 'whatsapp', 'হোয়াটসঅ্যাপ নম্বর', 'text', 'দেশের কোডসহ, যেমন 8801711002233' );
	pb_text_row( 'address_bn', 'ওয়্যারহাউস ঠিকানা (বাংলা)' );
	pb_text_row( 'address_en', 'ওয়্যারহাউস ঠিকানা (English)' );
	pb_text_row( 'hours_bn', 'হেল্পলাইনের সময় (বাংলা)' );
	pb_text_row( 'hours_en', 'হেল্পলাইনের সময় (English)' );
	pb_text_row( 'accent', 'অ্যাকসেন্ট রং (হেক্স)', 'text', 'সাদা লেখার সাথে কনট্রাস্ট ৪.৫:১ থাকতে হবে' );
	pb_text_row( 'free_delivery_bn', 'ফ্রি ডেলিভারির বার্তা (বাংলা)' );
	pb_text_row( 'free_delivery_en', 'ফ্রি ডেলিভারির বার্তা (English)' );
	echo '</tbody></table>';

	echo '<h2 class="title">হিরো ব্যানার</h2>';
	echo '<table class="form-table" role="presentation"><tbody>';
	pb_text_row( 'hero_rotate_seconds', 'ব্যানার বদলের সময় (সেকেন্ড)', 'number', 'ডিফল্ট ৩ — ২ থেকে ১৫ এর মধ্যে' );
	echo '</tbody></table>';
	echo '<p class="description">প্রতিটি ব্যানারে ছবি, লেখা, বাটনের লিংক আর <strong>ছবিতে ক্লিক করলে যাবে</strong> — দুটো লিংক আলাদা। খালি রাখলে ওই অংশে লিংক থাকবে না।</p>';
	echo '<div class="pb-repeat" data-pb-repeat="hero">';
	foreach ( $hero as $index => $row ) {
		pb_hero_row( $index, is_array( $row ) ? $row : array() );
	}
	if ( empty( $hero ) ) {
		pb_hero_row( 0 );
	}
	echo '</div>';
	printf(
		'<p><button type="button" class="button" data-pb-add="hero">+ নতুন ব্যানার</button></p>'
	);

	echo '<template id="pb-hero-template">';
	pb_hero_row( '__i__' );
	echo '</template>';

	echo '<h2 class="title">সেবার তথ্য (ট্রাস্ট স্ট্রিপ)</h2>';
	echo '<div class="pb-repeat" data-pb-repeat="trust">';
	foreach ( $trust as $index => $row ) {
		pb_trust_row( $index, is_array( $row ) ? $row : array() );
	}
	echo '</div>';
	printf( '<p><button type="button" class="button" data-pb-add="trust">+ নতুন সেবা</button></p>' );
	echo '<template id="pb-trust-template">';
	pb_trust_row( '__i__' );
	echo '</template>';

	echo '<h2 class="title">হোমপেজের সেকশন</h2>';
	echo '<p class="description">কোন সেকশন দেখাবে আর কোন ক্রমে — ছোট সংখ্যা আগে দেখাবে।</p>';
	echo '<table class="widefat striped pb-sections"><thead><tr><th>চালু</th><th>ক্রম</th><th>সেকশন</th><th>শিরোনাম (বাংলা)</th><th>শিরোনাম (English)</th></tr></thead><tbody>';

	$labels = pb_home_sections();

	foreach ( $sections as $row ) {
		if ( ! is_array( $row ) || ! isset( $row['type'], $labels[ $row['type'] ] ) ) {
			continue;
		}

		$type = (string) $row['type'];

		printf(
			'<tr><td><input type="checkbox" name="%1$s" value="1" %2$s /></td><td><input type="number" min="0" max="99" style="width:70px" name="%3$s" value="%4$s" /></td><td><strong>%5$s</strong></td><td><input type="text" class="regular-text" name="%6$s" value="%7$s" /></td><td><input type="text" class="regular-text" name="%8$s" value="%9$s" /></td></tr>',
			esc_attr( sprintf( 'pb_settings[sections][%s][enabled]', $type ) ),
			checked( ! empty( $row['enabled'] ), true, false ),
			esc_attr( sprintf( 'pb_settings[sections][%s][order]', $type ) ),
			esc_attr( (string) ( $row['order'] ?? 0 ) ),
			esc_html( $labels[ $type ] ),
			esc_attr( sprintf( 'pb_settings[sections][%s][title_bn]', $type ) ),
			esc_attr( (string) ( $row['title_bn'] ?? '' ) ),
			esc_attr( sprintf( 'pb_settings[sections][%s][title_en]', $type ) ),
			esc_attr( (string) ( $row['title_en'] ?? '' ) )
		);
	}

	echo '</tbody></table>';

	echo '<h2 class="title">কুপন ব্যানার ও ঘোষণা বার</h2>';
	echo '<table class="form-table" role="presentation"><tbody>';
	printf(
		'<tr><th scope="row">ঘোষণা বার</th><td><label><input type="checkbox" name="%s" value="1" %s /> চালু</label></td></tr>',
		esc_attr( pb_field_name( 'announcement_enabled' ) ),
		checked( ! empty( $settings['announcement_enabled'] ), true, false )
	);
	pb_text_row( 'announcement_bn', 'ঘোষণার লেখা (বাংলা)' );
	pb_text_row( 'announcement_en', 'ঘোষণার লেখা (English)' );
	printf(
		'<tr><th scope="row">কুপন ব্যানার</th><td><label><input type="checkbox" name="%s" value="1" %s /> চালু</label></td></tr>',
		esc_attr( pb_field_name( 'promo_enabled' ) ),
		checked( ! empty( $settings['promo_enabled'] ), true, false )
	);
	pb_text_row( 'promo_title_bn', 'কুপনের শিরোনাম (বাংলা)' );
	pb_text_row( 'promo_title_en', 'কুপনের শিরোনাম (English)' );
	pb_text_row( 'promo_code', 'কুপনের কোড' );
	pb_text_row( 'promo_label_bn', 'ছাড়ের লেখা (বাংলা)' );
	pb_text_row( 'promo_label_en', 'ছাড়ের লেখা (English)' );
	echo '</tbody></table>';

	echo '<h2 class="title">পণ্যসম্ভার ও ফুটার</h2>';
	echo '<table class="form-table" role="presentation"><tbody>';
	pb_text_row( 'collection_title_bn', 'পণ্যসম্ভারের শিরোনাম (বাংলা)' );
	pb_text_row( 'collection_title_en', 'পণ্যসম্ভারের শিরোনাম (English)' );
	pb_text_row( 'collection_desc_bn', 'পণ্যসম্ভারের বিবরণ (বাংলা)' );
	pb_text_row( 'collection_desc_en', 'পণ্যসম্ভারের বিবরণ (English)' );
	pb_text_row( 'copyright_bn', 'কপিরাইট (বাংলা)', 'text', '{year} ও {brand} স্বয়ংক্রিয়ভাবে বসবে' );
	pb_text_row( 'copyright_en', 'কপিরাইট (English)' );
	pb_text_row( 'footer_note_bn', 'ফুটারের নিচের বার্তা (বাংলা)' );
	pb_text_row( 'footer_note_en', 'ফুটারের নিচের বার্তা (English)' );
	echo '</tbody></table>';

	submit_button( 'সেটিংস সেভ করুন' );
	echo '</form>';

	echo '<hr />';
	echo '<h2 class="title">আমার সাইটের ডেটা</h2>';
	echo '<p class="description">থিমের সঙ্গে দেওয়া <code>data/catalog.json</code> থেকে ক্যাটাগরি, পণ্য, পেজ, মেনু আর এই সেটিংসগুলো একবারে বসানো হবে। আগের পণ্য/পেজ মুছবে না — শুধু নতুন যোগ হবে বা একই স্লাগের জিনিস হালনাগাদ হবে।</p>';
	printf(
		'<form method="post" action="%s"><input type="hidden" name="action" value="pb_seed_content" />%s<button type="submit" class="button button-primary" onclick="return confirm(\'আপনার সাইটে পঞ্চবিন্দুর কনটেন্ট বসাতে চান?\');">আমার সাইটের ডেটা বসান</button></form>',
		esc_url( admin_url( 'admin-post.php' ) ),
		wp_nonce_field( 'pb_seed_content', 'pb_seed_nonce', true, false )
	);

	echo '</div>';
}
