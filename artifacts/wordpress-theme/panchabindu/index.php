<?php
/**
 * Fallback template — blog posts and anything without a dedicated view.
 *
 * @package Panchabindu
 */

defined( 'ABSPATH' ) || exit;

get_header();
?>
<div class="pb-container">
	<div class="pb-page-head">
		<h1 class="pb-page-head__title">
			<?php
			if ( is_home() && ! is_front_page() ) {
				echo esc_html( single_post_title( '', false ) );
			} else {
				echo esc_html( pb_t( 'সাম্প্রতিক লেখা', 'Latest posts' ) );
			}
			?>
		</h1>
	</div>

	<?php if ( have_posts() ) : ?>
		<div class="pb-search-results">
			<?php
			while ( have_posts() ) :
				the_post();
				?>
				<article class="pb-search-result">
					<h2><a href="<?php echo esc_url( (string) get_permalink() ); ?>"><?php the_title(); ?></a></h2>
					<p><?php echo esc_html( wp_trim_words( wp_strip_all_tags( get_the_excerpt() ), 32 ) ); ?></p>
					<p class="pb-eyebrow" style="margin:6px 0 0;"><?php echo esc_html( (string) get_the_date() ); ?></p>
				</article>
				<?php
			endwhile;
			?>
		</div>
		<?php pb_pagination(); ?>
	<?php else : ?>
		<div class="pb-empty" style="margin-block:24px;">
			<h2><?php echo esc_html( pb_t( 'কিছু পাওয়া যায়নি', 'Nothing here yet' ) ); ?></h2>
			<p><a class="pb-section__link" href="<?php echo esc_url( pb_shop_url() ); ?>"><?php echo esc_html( pb_t( 'কেনাকাটা শুরু করুন', 'Start shopping' ) ); ?></a></p>
		</div>
	<?php endif; ?>
</div>
<?php
get_footer();
