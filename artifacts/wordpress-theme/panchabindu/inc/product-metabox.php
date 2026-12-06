<?php
/**
 * Product details metabox — price, stock, specs and variants in one place.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

/**
 * Register the metabox.
 */
function pb_add_product_metabox(): void {
	add_meta_box(
		'pb-product-details',
		'পণ্যের তথ্য (পঞ্চবিন্দু)',
		'pb_render_product_metabox',
		PB_PRODUCT_TYPE,
		'normal',
		'high'
	);
}
add_action( 'add_meta_boxes', 'pb_add_product_metabox' );

/**
 * Draw the fields.
 */
function pb_render_product_metabox( WP_Post $post ): void {
	wp_nonce_field( 'pb_save_product', 'pb_product_nonce' );

	echo '<style>.pb-fields{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));}';
	echo '.pb-fields label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;}';
	echo '.pb-fields input[type=text],.pb-fields input[type=number],.pb-fields textarea{width:100%;}</style>';

	echo '<div class="pb-fields">';

	foreach ( pb_product_fields() as $key => $field ) {
		$name  = '_pb_' . $key;
		$value = pb_product_meta( $post->ID, $key, '' );

		if ( in_array( $key, array( 'specs', 'variants', 'images' ), true ) ) {
			printf(
				'<label style="grid-column:1/-1;">%1$s<textarea name="%2$s" rows="3" spellcheck="false">%3$s</textarea></label>',
				esc_html( $field['label'] ),
				esc_attr( $name ),
				esc_textarea( is_string( $value ) ? $value : '' )
			);
			continue;
		}

		if ( 'boolean' === $field['type'] ) {
			printf(
				'<label style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" name="%1$s" value="1" %2$s /> %3$s</label>',
				esc_attr( $name ),
				checked( (bool) $value, true, false ),
				esc_html( $field['label'] )
			);
			continue;
		}

		$type = in_array( $field['type'], array( 'integer', 'number' ), true ) ? 'number' : 'text';
		$step = 'number' === $field['type'] ? '0.1' : '1';

		printf(
			'<label>%1$s<input type="%2$s" step="%3$s" name="%4$s" value="%5$s" /></label>',
			esc_html( $field['label'] ),
			esc_attr( $type ),
			esc_attr( $step ),
			esc_attr( $name ),
			esc_attr( (string) $value )
		);
	}

	echo '</div>';
	echo '<p class="description" style="margin-top:12px;">স্পেসিফিকেশন ও ভ্যারিয়েন্ট JSON আকারে থাকে — “আমার সাইটের ডেটা বসান” চালালে এগুলো নিজে থেকেই ভরে যাবে।</p>';
}

/**
 * Persist the fields.
 */
function pb_save_product_metabox( int $post_id ): void {
	if ( ! isset( $_POST['pb_product_nonce'] ) ) {
		return;
	}

	$nonce = sanitize_text_field( wp_unslash( $_POST['pb_product_nonce'] ) );

	if ( ! wp_verify_nonce( $nonce, 'pb_save_product' ) ) {
		return;
	}

	if ( defined( 'DOING_AUTOSAVE' ) && DOING_AUTOSAVE ) {
		return;
	}

	if ( ! current_user_can( 'edit_post', $post_id ) ) {
		return;
	}

	foreach ( pb_product_fields() as $key => $field ) {
		$name = '_pb_' . $key;

		if ( 'boolean' === $field['type'] ) {
			update_post_meta( $post_id, $name, isset( $_POST[ $name ] ) ? 1 : 0 );
			continue;
		}

		if ( ! isset( $_POST[ $name ] ) ) {
			continue;
		}

		$raw = wp_unslash( $_POST[ $name ] ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized

		switch ( $field['type'] ) {
			case 'integer':
				$value = (string) (int) $raw;
				break;
			case 'number':
				$value = (string) (float) $raw;
				break;
			default:
				$value = sanitize_textarea_field( (string) $raw );
				break;
		}

		update_post_meta( $post_id, $name, $value );
	}
}
add_action( 'save_post_' . PB_PRODUCT_TYPE, 'pb_save_product_metabox' );
