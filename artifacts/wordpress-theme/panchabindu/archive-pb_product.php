<?php
/**
 * Shop archive — category chips, sorting, product grid.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();

$pb_sort  = isset( $_GET['sort'] ) ? sanitize_key( wp_unslash( $_GET['sort'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
$pb_paged = max( 1, (int) get_query_var( 'paged' ) );

$pb_args = array(
	'post_type'      => PB_PRODUCT_TYPE,
	'post_status'    => 'publish',
	'posts_per_page' => 12,
	'paged'          => $pb_paged,
);

if ( 'price_asc' === $pb_sort || 'price_desc' === $pb_sort ) {
	$pb_args['meta_key'] = '_pb_price';
	$pb_args['orderby']  = 'meta_value_num';
	$pb_args['order']    = 'price_asc' === $pb_sort ? 'ASC' : 'DESC';
} else {
	$pb_args['orderby'] = 'date';
	$pb_args['order']   = 'DESC';
}

$pb_shop_query = new WP_Query( $pb_args );
$pb_title      = pb_t( (string) pb_opt( 'collection_title_bn', 'পণ্যসম্ভার' ), (string) pb_opt( 'collection_title_en', 'Catalogue' ) );
$pb_desc       = pb_t( (string) pb_opt( 'collection_desc_bn', '' ), (string) pb_opt( 'collection_desc_en', '' ) );
?>
<div class="pb-container">
	<div class="pb-page-head">
		<h1 class="pb-page-head__title"><?php echo esc_html( $pb_title ); ?></h1>
		<?php if ( '' !== trim( $pb_desc ) ) : ?>
			<p class="pb-page-head__desc"><?php echo esc_html( $pb_desc ); ?></p>
		<?php endif; ?>
	</div>

	<?php pb_category_chips(); ?>

	<div class="pb-toolbar">
		<span>
			<?php
			printf(
				/* translators: %s: number of products */
				esc_html( pb_t( '%s টি পণ্য', '%s products' ) ),
				esc_html( pb_number( (int) $pb_shop_query->found_posts ) )
			);
			?>
		</span>

		<form method="get" action="<?php echo esc_url( pb_shop_url() ); ?>">
			<label class="screen-reader-text" for="pb-sort"><?php echo esc_html( pb_t( 'সাজান', 'Sort by' ) ); ?></label>
			<select id="pb-sort" name="sort" onchange="this.form.submit()">
				<option value="" <?php selected( $pb_sort, '' ); ?>><?php echo esc_html( pb_t( 'নতুন আগে', 'Newest first' ) ); ?></option>
				<option value="price_asc" <?php selected( $pb_sort, 'price_asc' ); ?>><?php echo esc_html( pb_t( 'কম দাম আগে', 'Price: low to high' ) ); ?></option>
				<option value="price_desc" <?php selected( $pb_sort, 'price_desc' ); ?>><?php echo esc_html( pb_t( 'বেশি দাম আগে', 'Price: high to low' ) ); ?></option>
			</select>
		</form>
	</div>

	<?php if ( $pb_shop_query->have_posts() ) : ?>
		<div class="pb-grid">
			<?php
			while ( $pb_shop_query->have_posts() ) :
				$pb_shop_query->the_post();
				pb_product_card( (int) get_the_ID() );
			endwhile;
			?>
		</div>

		<?php
		$pb_links = paginate_links(
			array(
				'total'     => (int) $pb_shop_query->max_num_pages,
				'current'   => $pb_paged,
				'type'      => 'array',
				'prev_text' => '←',
				'next_text' => '→',
				'add_args'  => $pb_sort ? array( 'sort' => $pb_sort ) : array(),
			)
		);

		if ( ! empty( $pb_links ) ) {
			echo '<nav class="pb-pagination" aria-label="' . esc_attr( pb_t( 'পৃষ্ঠা', 'Pages' ) ) . '">';
			foreach ( $pb_links as $pb_link ) {
				echo wp_kses_post( $pb_link );
			}
			echo '</nav>';
		}
		?>
	<?php else : ?>
		<?php wp_reset_postdata(); ?>
		<div class="pb-empty">
			<h2><?php echo esc_html( pb_t( 'এখনো কোনো পণ্য যোগ করা হয়নি', 'No products yet' ) ); ?></h2>
			<p><?php echo esc_html( pb_t( 'অ্যাডমিন → পঞ্চবিন্দু সেটিংস থেকে “আমার সাইটের ডেটা বসান” চাপলে পণ্য চলে আসবে।', 'Run “আমার সাইটের ডেটা বসান” from Appearance → পঞ্চবিন্দু সেটিংস to import the catalogue.' ) ); ?></p>
		</div>
	<?php endif; ?>
</div>
<?php
get_footer();
