<?php
/**
 * Search results — products get cards, everything else gets a list row.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();

global $wp_query;
$pb_products = array();
$pb_others   = array();

if ( have_posts() ) {
	foreach ( $wp_query->posts as $pb_post ) {
		if ( PB_PRODUCT_TYPE === $pb_post->post_type ) {
			$pb_products[] = (int) $pb_post->ID;
		} else {
			$pb_others[] = $pb_post;
		}
	}
}
?>
<div class="pb-container">
	<div class="pb-page-head">
		<h1 class="pb-page-head__title">
			<?php
			printf(
				/* translators: %s: search term */
				esc_html( pb_t( '“%s” এর ফলাফল', 'Results for “%s”' ) ),
				esc_html( get_search_query() )
			);
			?>
		</h1>
		<p class="pb-page-head__desc">
			<?php
			printf(
				/* translators: %s: result count */
				esc_html( pb_t( '%s টি ফলাফল পাওয়া গেছে।', '%s results found.' ) ),
				esc_html( pb_number( (int) $wp_query->found_posts ) )
			);
			?>
		</p>
	</div>

	<?php if ( ! empty( $pb_products ) ) : ?>
		<div class="pb-grid" style="padding-block:20px 8px;">
			<?php foreach ( $pb_products as $pb_product_id ) : ?>
				<?php pb_product_card( $pb_product_id ); ?>
			<?php endforeach; ?>
		</div>
	<?php endif; ?>

	<?php if ( ! empty( $pb_others ) ) : ?>
		<div class="pb-search-results">
			<?php foreach ( $pb_others as $pb_post ) : ?>
				<article class="pb-search-result">
					<h2><a href="<?php echo esc_url( (string) get_permalink( $pb_post ) ); ?>"><?php echo esc_html( get_the_title( $pb_post ) ); ?></a></h2>
					<p><?php echo esc_html( wp_trim_words( wp_strip_all_tags( (string) $pb_post->post_excerpt ? $pb_post->post_excerpt : $pb_post->post_content ), 30 ) ); ?></p>
				</article>
			<?php endforeach; ?>
		</div>
	<?php endif; ?>

	<?php if ( empty( $pb_products ) && empty( $pb_others ) ) : ?>
		<div class="pb-empty" style="margin-block:24px;">
			<h2><?php echo esc_html( pb_t( 'কোনো ফলাফল নেই', 'No results' ) ); ?></h2>
			<p><?php echo esc_html( pb_t( 'অন্য শব্দে খুঁজে দেখুন, অথবা সরাসরি দোকানে ঢুঁ মারুন।', 'Try another word, or browse the shop.' ) ); ?></p>
			<p><a class="pb-btn" href="<?php echo esc_url( pb_shop_url() ); ?>"><?php echo esc_html( pb_t( 'সব পণ্য', 'Shop all' ) ); ?></a></p>
		</div>
	<?php endif; ?>

	<?php pb_pagination(); ?>
</div>
<?php
get_footer();
