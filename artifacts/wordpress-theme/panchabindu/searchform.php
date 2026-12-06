<?php
/**
 * Search form.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;
?>
<?php $pb_field_id = 'pb-search-' . wp_unique_id(); ?>
<form role="search" method="get" class="pb-search-form" action="<?php echo esc_url( home_url( '/' ) ); ?>" style="display:flex;gap:8px;">
	<label class="screen-reader-text" for="<?php echo esc_attr( $pb_field_id ); ?>"><?php echo esc_html( pb_t( 'খুঁজুন', 'Search' ) ); ?></label>
	<input id="<?php echo esc_attr( $pb_field_id ); ?>" type="search" name="s" value="<?php echo esc_attr( get_search_query() ); ?>" placeholder="<?php echo esc_attr( pb_t( 'পণ্য খুঁজুন…', 'Search products…' ) ); ?>" />
	<input type="hidden" name="post_type" value="<?php echo esc_attr( PB_PRODUCT_TYPE ); ?>" />
	<button type="submit" class="pb-btn"><?php echo esc_html( pb_t( 'খুঁজুন', 'Search' ) ); ?></button>
</form>
