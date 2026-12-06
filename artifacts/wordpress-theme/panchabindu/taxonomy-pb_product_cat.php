<?php
/**
 * Category archive — same layout as the shop, scoped to one category.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();

$pb_term = get_queried_object();
?>
<div class="pb-container">
	<div class="pb-page-head">
		<p class="pb-eyebrow"><?php echo esc_html( pb_t( 'ক্যাটাগরি', 'Category' ) ); ?></p>
		<h1 class="pb-page-head__title"><?php echo esc_html( $pb_term instanceof WP_Term ? pb_term_name( $pb_term ) : '' ); ?></h1>
		<?php if ( $pb_term instanceof WP_Term && '' !== trim( (string) $pb_term->description ) ) : ?>
			<p class="pb-page-head__desc"><?php echo esc_html( $pb_term->description ); ?></p>
		<?php endif; ?>
	</div>

	<?php pb_category_chips(); ?>

	<?php if ( have_posts() ) : ?>
		<div class="pb-grid" style="padding-block:20px 8px;">
			<?php
			while ( have_posts() ) :
				the_post();
				pb_product_card( (int) get_the_ID() );
			endwhile;
			?>
		</div>
		<?php pb_pagination(); ?>
	<?php else : ?>
		<div class="pb-empty" style="margin-block:24px;">
			<h2><?php echo esc_html( pb_t( 'এই ক্যাটাগরিতে এখনো পণ্য নেই', 'No products in this category yet' ) ); ?></h2>
			<p><a class="pb-section__link" href="<?php echo esc_url( pb_shop_url() ); ?>"><?php echo esc_html( pb_t( 'সব পণ্য দেখুন', 'Browse all products' ) ); ?></a></p>
		</div>
	<?php endif; ?>
</div>
<?php
get_footer();
